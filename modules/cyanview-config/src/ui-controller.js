import { createSpreadsheetContextMenu, prepareSpreadsheetRuntime, mountSpreadsheetControls, mountSpreadsheetColumnGroup, mountSpreadsheetReorder, mountSpreadsheetResize, mountSpreadsheetColumnEditor, mountSpreadsheetViewport, seedSpreadsheetZoom, mountSpreadsheetToolbar, spreadsheetLaneCell, mountSpreadsheetLaneHeading, SPREADSHEET_LANE_ATTRIBUTES } from '@hubble/module-sdk/spreadsheet-controls';
import { columnSectionItems, sectionItemId, withSectionVisibility, withShownWhenCollapsed } from './column-sections-model.js';
import { cameraChoiceKey } from './choice-context.js';
import { cyanviewCameraModels } from './camera-models.js';
import { PresentationLedger } from './presentation-ledger.js';
import { lensConnectionShown, lensConnectionTarget, lensConnectionValue, portLabel } from './lens-connection.js';
import { nextSetupGuideProgress, parseSetupGuideProgress, setupGuideStartsItself, setupGuideSteps } from './setup-guide-model.js';
import { buildTourSampleShow, needsTourSampleShow, TOUR_SAMPLE_NOTICE, TOUR_SAMPLE_ONLINE_IDS } from './tour-sample-plan.js';
import { addressPatternProblem, deviceKinds, deviceNumber, fillAddress, fillName, firstNumberIn, highestNumber, initialDefaults, numberFromName, validateDefaults } from './defaults-model.js';
import { mergeShows, samePlans } from './plan/merge.js';
import { emptyShow } from './plan/types.js';
import { camerasOn, hostOf, hubbleAddress, lanOf, nameOf as showName, numberOf as controllerNumber, shortSerial, spoken as spokenName } from './plan/derive.js';
import { addController, addRcp, adoptCamera, assign as assignCamera, clearController, deleteCamera as deletePlanCamera, dropLan, EditRefused, keepSheetValues, noLan, numberController, remembered, removeController, renameController, replace as replaceController, restoreToController, setAddresses, setAutoMaster, setCameraLan, setCopy, setExtraLans, setLan, setMaster as setPlanMaster, setType, setWan, share as shareController, swap as swapControllers, swapNumbers, take as takeController, unassign as unassignCamera, useControllerValues, useSpare } from './plan/edits.js';
import { cameraDifference } from './plan/status.js';
import { holds, limitOf, typedTwice } from './plan/problems.js';
import { interrupts, only as scopeOf } from './send/steps.js';
import { baseFromSerial } from './model.js';
import { addressHolder, cameraNotSent, cameraRows, cancelled as cancelledChange, changeGroups, controllerChoices as planControllerChoices, controllerText, deviceRows as planDeviceRows, kept as keptRows, lanText, list as listWords, many as countOf, needsController, remiCell, remiColumns as remiReceivers, portText, settingWord, syncText, typeLabels } from './page/rows.js';
import { windowParts, windowPartOfTab, windowPartTabs } from './window-parts.js';
import { confirm as hubbleConfirm, mountMeter as hubbleMeter, mountSegmented as hubbleSegmented, mountStepper as hubbleStepper, mountSwitch as hubbleSwitch, showToast as hubbleToast } from '@hubble/module-sdk/controls';
import { mountDialog, mountMenu, mountPopover, mountSidePanel, promptForm, sheetChoicesValue, sheetChosenValues } from '@hubble/module-sdk/page-kit';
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
  let tourSampleActive=false,tourRealShow=null,tourRealDeviceOnline=null;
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
  // The controllers and cameras as the sheets draw them, from the plan (ui-plan.js).
  const devices = [];
  let lans = [], cameras = [];

  let tab='cameras',results=[],scanTimer=null,reviewItems=[];
  const openControllers=new Set();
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
  // A message about what was just done is Hubble's toast, and the caller says which kind it is (the owner's rule of
  // Dec 14, 2026; until then a pattern on the words guessed, and guessed wrong both ways):
  // - toast() is news, a plain pill. `undo` puts back what the message is about: the pill then carries Undo, and ⌘Z
  //   runs it while it shows.
  // - failureToast() is the failure card: something the operator asked for did not happen, and nothing else on the
  //   page shows it.
  // - A value the page will not take, or a cell that was cleared, raises neither. Its cell says why: the cell's
  //   `invalid` reason on a sheet (refuseDeviceCell, refuseCameraCell, panelRefused), refuseField() on a box.
  function toast(message,{undo,detail}={}){
    void hubbleToast({title:String(message),...(detail?{message:detail}:{}),...(undo?{undo}:{})});
  }
  function failureToast(message,{undo,detail}={}){
    void hubbleToast({kind:'failure',title:String(message),...(detail?{message:detail}:{}),...(undo?{undo}:{})});
  }
  // What Hubble's sheet or one of its controls hands to onError. Two of its sentences are for the operator and are
  // news, not a failure: an Undo or Redo it left alone because the cell changed since, and a selection past its limit.
  // Anything else is an error inside the page or Hubble: the operator is told which part and what to do, and the
  // error's own text goes to the console for support.
  const sheetOwnWords=/, so (?:Undo|Redo) left (?:it as it is|them as they are)$|^Select at most /;
  function sheetProblem(error,words){
    const said=String(error?.message??'');
    if(sheetOwnWords.test(said)){toast(said);return;}
    console.error('Cyanview:',error);
    failureToast(words);
  }
  const sheetHitProblem=name=>'The '+name+' sheet hit a problem. Close the Cyanview page and open it again.';
  const sheetNotSetUp=name=>'The '+name+' sheet could not be set up. Close the Cyanview page and open it again.';
  // A box that would not take what was typed says why on itself: Hubble's Not valid outline, and the reason as its tip,
  // until it is typed in again.
  function refuseField(input,reason){
    if(!input)return;
    setAttr(input,'aria-invalid','true');setTip(input,reason);
    input.addEventListener('input',()=>{setAttr(input,'aria-invalid',null);setTip(input,'');},{once:true});
  }
  let lastSavedPrivateContent='';
  function remember(){
    try{const snapshot={modelContent:{activeTab:tab,layout:'Fleet LAN sheet',cameraOrganization:'Expandable spreadsheet per RCP/RIO',sendMode:ui.sendMode,sendModeScope:'Camera/lens and LAN',density:ui.density,lensColumns:ui.lensColumns,deviceOrder:orderedDevices().slice(0,16).map(d=>d.name),lensPresentation:'Inline Iris, Zoom and Focus column groups',reordering:'Drag handles with Alt+Up/Down keyboard support',columnVisibility:'Individual column checkboxes per sheet',hiddenCameraColumns:[...hiddenCameraColumns('rcp1')],hiddenLanColumns:[...hiddenLanColumns],remiSharing:'Managed camera sources'},privateContent:{revision:6,hiddenCameraColumnsByDevice:Object.fromEntries(Object.entries(hiddenCameraColumnsByDevice).map(([id,fields])=>[id,[...fields]])),hiddenLanColumns:[...hiddenLanColumns],tab,ui:{...ui},axisGroupsByDevice:JSON.parse(JSON.stringify(axisGroupsByDevice)),deviceOrder:orderedDevices().map(d=>d.id),openControllers:[...openControllers],cameraSortByDevice:JSON.parse(JSON.stringify(cameraSortByDevice)),cameraLayouts:saveCameraLayouts(),cameraSheetsByDevice:saveCameraSheets(),remiDrafts:saveRemiDrafts(),remiView:saveRemiView(),scanRange:$('scan-range').value,deviceFilter:$('device-filter').value}};lastSavedPrivateContent=JSON.stringify(snapshot.privateContent);if(capturingUiState)return snapshot;if(moduleBridge){return persistPlan(snapshot);}const p=window.openai?.setWidgetState?.(snapshot);if(p?.catch)p.catch(()=>{});}catch{}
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
    // none at all is off, not healthy. During tour sample mode, keep the header status truthful to real controllers.
    const realControllers=tourSampleActive&&tourRealShow?planDeviceRows(tourRealShow):devices;
    const online=tourSampleActive&&tourRealShow?realControllers.filter(d=>tourRealDeviceOnline?.get(d.id)).length:devices.filter(d=>d.online).length,live=$('live-summary');
    setText(live,realControllers.length?online+' of '+realControllers.length+' online':'No controllers');
    setAttr(live,'data-tone',!realControllers.length?'off':online===realControllers.length?'healthy':'attention');
    // The installed module's look (owner decision 15): grey words, and a still dot in the tone's colour. Hubble's status
    // colours attention's words amber; its dot is still when healthy, breathing only while busy (decision 31).
    setAttr(live,'data-hubble-own',"The controllers' count keeps the installed module's look (owner decision 15): grey words, and a still dot in the state's colour");
    setText($('saved-label'),(tourSampleActive||moduleBridge?.preview||!moduleBridge?'Sample data · ':persistence==='saving'?'Saving… · ':persistence==='failed'?'Changes not saved · ':persistence==='draft'?'Unsaved edits · ':moduleBridge.simulated?'Simulated · ':'Workspace saved · ')+ui.sendMode);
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
  // The mode is a switch, and the switch shows it: changing it brings up no toast (asked Dec 14, 2026).
  function setSendMode(mode){if(ui.sendMode===mode)return;ui.sendMode=mode;syncSummary();remember();}
  void hubbleSegmented({root:root.querySelector('[data-slot="send-mode"]'),label:'Send mode',layout:'inline',getState:()=>({value:ui.sendMode,options:[{value:'Manual',label:'Manual'},{value:'Auto send',label:'Auto send'}]}),onValueChange:setSendMode}).then(mounted=>{sendModeControl=mounted;});
  function paintItem(item){
    paintSync();
    // A camera has a row on each sheet it shows on: the Cameras sheet and, under Devices › By controller, its
    // controller's own sheet. Each is marked.
    for(const row of root.querySelectorAll('tr[data-id="'+item.id+'"]')){
      row.querySelectorAll('[data-field]').forEach(el=>el.closest('td').classList.toggle('hc-changed',item.dirty.has(el.dataset.field)||routeChanged(item,el.dataset.field)));
      if(item.deleting)row.querySelectorAll('[data-field]').forEach(el=>el.toggleAttribute('data-cv-off',true));
    }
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
    let columns=[{id:'row',label:'',width:26,frozen:0},{id:'number',label:'#',width:52,frozen:50},{id:'name',label:'Name',width:deviceId===cameraSetupSheet?136:160,frozen:78}];
    columns.push({id:'model',label:'Model',width:deviceId===cameraSetupSheet?104:120},{id:'ip',label:'Camera IP',width:deviceId===cameraSetupSheet?122:142});
    columns.push({id:'port',label:'Port',width:68},{id:'login',label:'Username',width:102},{id:'password',label:'Password',width:104});
    // Camera Control Enabled is on no sheet (asked Dec 11 and 15, 2026): the setting is kept, unseen.
    columns.push({id:'control',label:'Camera',width:104},{id:'cameraEnabled',label:'Camera Enabled',width:236},{id:'priority',label:'Priority',width:250},{id:'recording',label:'Recording',width:96},{id:'cameraStatus',label:'Recording status',width:200});
    columns.push({id:'lens',label:'Lens model',width:126},{id:'connection',label:'Lens connection',width:116});
    for (const axis of ['iris', 'zoom', 'focus']) {
      columns.push(...cameraAxisColumns(deviceId, axis));
    }
    // The Source or Master RCP goes after the settings people paste as a block, and the frozen
    // columns keep the delete button on screen however far the sheet scrolls.
    if (deviceId !== allCamerasSheet) {
      columns.splice(columns.findIndex(column => column.id === 'password') + 1, 0, ...(deviceId === cameraSetupSheet ? [{ id: 'sourceType', label: 'Type', width: 84 }, { id: 'source', label: 'Controller', width: 190 }, { id: 'lan', label: 'LAN IP', width: 146 }] : [{ id: 'remiMaster', label: 'Master RCP', width: 130 }]));
      if (deviceId !== cameraSetupSheet) columns.splice(columns.findIndex(column => column.id === 'name') + 1, 0, { id: 'remove', label: '', width: 58, tool: true, frozen: 0 });
    }
    columns.push({ id: 'sync', label: 'Sync', width: deviceId === cameraSetupSheet ? 206 : 70 });
    // On Configuration a row begins with its camera's number, and its bin is in its name's cell.
    if (deviceId === cameraSetupSheet) columns = arrangeSetupColumns(cameraSheetView(deviceId) === 'columns' ? columns : columns.filter(column => column.id !== 'row'));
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
      if(column.tool)return column.id==='addRcp'?'<td class="hc-empty-axis" aria-hidden="true"></td>':removeCell(camera,column,deviceId);
      const p=lensCapabilities(camera),field=column.id,changed=camera.dirty.has(cameraField(camera,field))||routeChanged(camera,field),inactive=isLensSetting(field)&&!lensFieldUsed(camera,field)&&!irisSwapCell(camera,field);
      let content='',attrs=' data-column="'+field+'"'+(field==='row'?' role="rowheader" aria-label="Camera '+esc(camera.number)+'" data-hubble-row-number':' role="gridcell"'+cameraCellPosition(deviceId,camera.id,field)),classes=[];
      if(column.frozen!==undefined){classes.push('hc-camera-frozen');attrs+=frozenMark(column);}
      if(changed)classes.push('hc-changed');if(inactive)classes.push('hc-axis-inactive');
      if(field==='row')classes.push('hc-camera-row-gutter');
      else if(field==='controlEnabled'){classes.push('hc-check');content=cameraControlCell(camera);}
      else if(isAssignmentField(field)){if(field.startsWith('remi:'))classes.push('hc-check');content=assignmentCell(camera,field,deviceId);}
      else if(field==='number'||field==='name')content=inputCell(camera,field,camera[field])+(field==='name'&&deviceId===cameraSetupSheet?rowBin(camera):'');
      else if(field==='model')content=cameraChoiceCell(camera,field);
      else if(field==='ip')content=camera.model==='Alpha-USB'?cameraChoiceCell(camera,'usb'):inputCell(camera,'ip',camera.ip,'hc-mono');
      else if(field==='control')content=cameraStateCell(camera);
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
      else if(['port','login','password'].includes(field))content=inputCell(camera,field,field==='password'&&camera.password?'••••':field==='port'?cameraPort(camera):camera[field],field==='port'?'hc-mono'+(camera.port?'':' hc-route-none'):'',camera.model==='Alpha-USB');
      else if(field==='sync'){attrs+=' data-sync-id="'+camera.id+'"';content=syncMarkup(camera);}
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
      return '<section class="hc-controller" data-controller="'+d.id+'"><div class="hc-controller-header"><button type="button" class="hc-controller-handle" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="reorder:'+d.id+'" draggable="true" data-reorder-handle="'+d.id+'" aria-label="Reorder '+esc(d.name)+'" aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown">'+icon('grip-vertical')+'</button><button type="button" class="hc-controller-expander" data-hubble-button="quiet" data-hubble-key="expand:'+d.id+'" data-action="toggle-controller" data-id="'+d.id+'" aria-expanded="'+open+'" aria-controls="hc-controller-'+d.id+'">'+icon(open?'chevron-down':'chevron-right')+'<strong>'+esc(d.name)+'</strong><span class="hc-device-type">'+d.kind+'</span><span class="hc-controller-serial">'+esc(d.serial)+'</span></button><span class="hc-controller-camera-count">'+rows.length+' camera'+(rows.length===1?'':'s')+'</span>'+cameraControlCount(d)+status(d.online)+'<span class="hc-controller-pending" data-controller-pending></span></div><div id="hc-controller-'+d.id+'"'+(!open?' hidden':'')+'><div class="hc-controller-tools" data-hubble-strip="toolbar" role="toolbar" aria-label="'+esc(d.name)+' tools">'+cameraCountControl(d.id)+'<button type="button" data-hubble-button="danger" data-hubble-key="delete-camera:'+d.id+'" data-action="delete-controller" data-id="'+d.id+'" disabled>'+icon('trash-2')+'<span data-camera-delete-label>Delete camera</span></button>'+cameraControlTools(d)+'<span data-hubble-spacer></span><div data-hubble-group><button type="button" data-hubble-button="danger" data-hubble-key="clear-cameras:'+d.id+'" data-action="clear-device-cameras" data-id="'+d.id+'"'+(rows.length?'':' disabled')+'>'+icon('eraser')+'Clear all cameras</button><button type="button" data-hubble-button="danger" data-hubble-key="remove-device:'+d.id+'" data-action="remove-device" data-id="'+d.id+'" aria-label="Remove '+esc(d.name)+' from managed list">'+icon('trash-2')+'Remove device</button><button type="button" data-hubble-button="other" data-hubble-key="send-controller:'+d.id+'" data-busy-verb="Sending" data-hubble-count="0" data-action="send-controller" data-id="'+d.id+'">'+icon('send')+'Send changes</button></div>'+cameraSelectionStrip(d.id)+'</div><div class="hc-sheet"><div class="hc-scroll" data-hubble-sheet-scroll><table class="hc-grid" role="grid" data-hubble-sheet data-camera-device="'+d.id+'" aria-label="Camera and lens spreadsheet for '+esc(d.name)+'">'+cameraGrid(rows,d.id)+'</table></div></div><span class="hc-visually-hidden" data-connection-note>'+esc(connectionNote(d))+'</span></div></section>';
    }).join('');syncSummary();icons();
    for(const [id,left] of scrolls){const scroll=root.querySelector('[data-controller="'+id+'"] .hc-scroll');if(scroll)scroll.scrollLeft=left;}
  }
  function setTab(next,save=true){if(next==='discovery')next='devices';tab=next;root.querySelectorAll('[data-tab]').forEach(el=>setAttr(el,'aria-selected',String(el.dataset.tab===next)));for(const id of ['devices','setup','cameras'])root.querySelector('#hc-'+id).hidden=id!==next;refreshCameraSheets();if(save)remember();}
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
  function showReview(items,kind,deleting=false){
    if(!items.length)return;reviewItems=items.map(i=>i.id);
    const remiRemoval=deleting&&importedCamera(items[0]);
    const title=deleting?(remiRemoval?'Remove REMI camera':'Delete camera from device'):kind==='lan'?'Send LAN changes':'Send camera changes';
    modalLayer.innerHTML='<section class="hc-modal" aria-labelledby="hc-review-title"><div class="hc-modal-head"><div><h3 id="hc-review-title">'+title+'</h3><p>'+items.length+' '+(deleting?'camera':'change')+(items.length===1?'':'s')+' · '+new Set(items.map(i=>i.device)).size+' devices</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">'+icon('x')+'</button></div><div class="hc-modal-body">'+items.map(item=>'<div class="hc-change-item"><div><strong>'+esc(device(item.device).name)+(kind==='camera'?' · Camera '+esc(item.number):'')+'</strong><span class="hc-caption">'+esc(deleting?'Delete':kind==='lan'?item.operation:item.isNew?'Create':'Update')+'</span></div>'+(kind==='lan'?'<div class="hc-diff hc-mono"><span class="hc-before">'+esc(item.current||'Not assigned')+'</span>'+icon('arrow-right')+'<span class="hc-after">'+esc(item.planned)+'</span></div><small>Management retained · '+esc(device(item.device).base)+'</small>':'<div>'+esc(item.name)+'</div><small>'+esc(item.model+(item.lens!=='None'?' · '+item.lens+' / '+item.lensPort:''))+'</small>')+'</div>').join('')+'</div><div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Cancel</button><button class="'+(deleting?'hc-button hc-danger':'hc-primary')+'" data-hubble-button="'+(deleting?'danger':'main')+'" data-action="confirm-send" data-kind="'+kind+'" data-delete="'+deleting+'">'+(deleting?(remiRemoval&&ui.sendMode==='Manual'?'Stage removal':remiRemoval?'Remove camera':'Delete camera'):'Send '+items.length+' changes')+'</button></div></section>';openPageDialog();icons();
  }
  function addCamera(id,model){
    if(cameras.length>=512){failureToast('A project holds 512 cameras at most.');return;}
    const nums=(id?cameras.filter(c=>c.device===id):cameras).map(c=>Number(c.number));
    const c={id:'new-camera-'+Date.now(),device:id,number:String(Math.max(0,...nums)+1),name:'New camera',model,ip:'',lens:'None',lensPort:'None',online:null,pending:true,result:model==='Choose model…'?'Incomplete':'Pending',port:model==='Alpha-USB'?'':'80',login:model==='Alpha-USB'?'':'admin',password:'',isNew:true,dirty:new Set(['number','name','model','ip','lens','lensPort']),revision:0,jobs:0};
    cameras.push(c);openControllers.add(id);renderCameras();if(ui.sendMode==='Auto send'&&!valid(c,'camera'))sendItems([c],'camera');toast(id?'Camera row added to '+device(id).name:'Camera added · choose its Type');remember();
  }
  // A new LAN address goes on the device whose row is selected, or the first. The Show list that once chose it filtered an
  // earlier LAN list and nothing on this sheet, so it is off the Devices line (asked Dec 14, 2026: "I don't know what that means").
  function addLan(){const id=(typeof selectedDeviceId==='string'&&device(selectedDeviceId)?selectedDeviceId:orderedDevices()[0]?.id)||'';lans.push({id:'new-lan-'+Date.now(),device:id,type:'LAN',iface:'LAN1',current:'',planned:'',operation:'Add',pending:true,result:'Incomplete',dhcp:false,gateway:'',dns1:'',dns2:'',dirty:new Set(['planned']),revision:0,jobs:0});renderLans();remember();}
  function renderResults(){renderDeviceSheet();}
  /** How far a scan has got, as Hubble's progress bar beside the scan's words. */
  function paintScanProgress(percent){const bar=$('scan-progress');bar.hidden=percent===null;if(percent!==null)bar.value=percent;}
  function startScan(){
    
    if(scanTimer)return;const range=$('scan-range').value==='custom'?$('custom-range').value.trim():$('scan-range').value;
    const parts=range.split('/');if(!ipv4(parts[0])||!/^\d{1,2}$/.test(parts[1]||'')||Number(parts[1])<16||Number(parts[1])>32){refuseField($('custom-range'),'Not a network range. Enter one such as 10.20.101.0/24.');$('custom-range').focus();return;}
    const candidates=[...devices.filter(d=>['rcp1','rio1','rio2'].includes(d.id)),{id:'rcp3',name:'RCP 03',kind:'RCP',serial:'CY-RCP-10-56',base:'10.192.10.56',alias:'10.20.101.202',online:true},{id:'rio4',name:'RIO 04',kind:'RIO',serial:'CY-RIO-62-21',base:'10.192.62.21',alias:'10.20.101.111',online:true}].map(d=>({...d,base:range.startsWith('10.20')?(d.alias||d.base):d.base,alias:range.startsWith('10.20')?d.base:d.alias}));
    let tick=0;const total=Math.max(1,2**(32-Number(parts[1]))-(Number(parts[1])<31?2:0));results=[];selectedResults.clear();action('scan').disabled=true;action('stop-scan').hidden=false;$('scan-label').textContent='Scanning '+range;
    scanTimer=setInterval(()=>{tick++;const percent=Math.min(tick*10,100);paintScanProgress(percent);$('scan-addresses').textContent=Math.round(total*percent/100).toLocaleString()+' / '+total.toLocaleString();results=candidates.slice(0,Math.min(5,Math.ceil(tick/2)));results.forEach(r=>{if(!devices.some(d=>d.serial===r.serial))selectedResults.add(r.id);});renderResults();if(percent===100){clearInterval(scanTimer);scanTimer=null;action('scan').disabled=false;action('stop-scan').hidden=true;paintScanProgress(null);$('scan-label').textContent='Scan complete · '+range;remember();}},240);
  }
  function addResults(){let count=0;for(const r of results)if(selectedResults.has(r.id)&&!devices.some(d=>d.serial===r.serial)){const d={...r};if(d.base.startsWith('10.20.')&&d.alias.startsWith('10.192.')){const before=d.base;d.base=d.alias;d.alias=before;}devices.push(d);count++;lans.push({id:'lan-'+d.id,device:d.id,type:'LAN',iface:'LAN1',current:d.alias?d.alias+'/16':'',planned:d.alias?d.alias+'/16':'',operation:'Keep',pending:false,result:'In sync',dhcp:false,gateway:'',dns1:'',dns2:'',dirty:new Set(),revision:0,jobs:0});}selectedResults.clear();syncFilter();renderResults();renderLans();renderCameras();toast(count+' devices added');remember();}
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
      case 'confirm-send':{const kind=b.dataset.kind,items=(kind==='lan'?lans:cameras).filter(i=>reviewItems.includes(i.id));closePageDialog();break;}
      case 'add-lan':addLan();break;
      case 'scan':startScan();break;
      case 'stop-scan':if(moduleBridge&&!moduleBridge.preview)void moduleBridge.stopScan().catch(error=>failureToast(error.message||'Discover could not be stopped'));if(scanTimer)clearInterval(scanTimer);scanTimer=null;action('scan').disabled=false;action('stop-scan').hidden=true;paintScanProgress(null);$('scan-label').textContent='Scan stopped · partial results';break;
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
  // ── The plan (the rewrite approved Dec 15, 2026) ──
  // `show` is the plan: what the owner set. Nothing but an edit changes it. The sheet's rows are copies of it to write on:
  // the sheet's scripts change a row and call remember(), and what was changed becomes an edit here (page/rows.ts). What a
  // controller confirmed and what it last said come from the worker, beside it.
  let show = emptyShow(), planLoaded = false, sendState = { state: 'idle', done: 0, total: 0, cameras: {}, controllers: {}, failed: {}, steps: {}, sent: [] }, observed = { cameras: {}, existing: {}, lans: {}, clashes: [] };
  let liveObservations = {}, observedHeard = false;
  const planCamera = id => show.cameras.find(row => row.id === id);
  const planController = id => show.controllers.find(row => row.id === id);
  const planLive = { online: id => device(id)?.online ?? null, observed: id => observed.cameras?.[id], seen: {
    controllerOnline: id => device(id)?.online ?? null, existing: id => observed.existing?.[id]?.filter(row => !row.copy).length ?? 0,
    clash: id => lanClashOf(id),
    camera: id => { const live = cameraControlState.cameras?.[id]; return live && { online: live.online, lens: live.lens ?? null, enabled: observed.enabled?.[id] ?? null }; },
  } };
  /** A LAN IP this controller shares with another one, and who that is. One outside Devices comes first: it is the one to change. */
  function lanClashOf(id) {
    const rows = (observed.clashes ?? []).filter(row => row.controllers.includes(id) && (row.outside || row.controllers.length > 1)), row = rows.find(item => item.outside) ?? rows[0];
    if (!row || row.outside && planDeviceBySerial(row.outside)) return undefined;
    const other = row.outside ? null : planController(row.controllers.find(item => item !== id));
    return row.outside ? { address: row.address, serial: row.outside, other: shortName(row.outside), cameras: row.cameras ?? [], wants: id } : other ? { address: row.address, serial: other.serial, other: spokenName(show, other), id: other.id, cameras: [], wants: id } : undefined;
  }
  const planDeviceBySerial = serial => show.controllers.find(row => row.serial.toUpperCase() === serial.toUpperCase());
  /** The trouble with one cell of a row, as its sheet says it. */
  function cellProblem(row, field) { const camera = planCamera(row.id), wrong = camera && !sendingNow() ? syncText(show, camera, planLive, sendState).problem : null; return wrong?.field === field && wrong.kind !== 'lens-offline' ? { attention: wrong.detail } : {}; }
  const importedCamera = () => false, unassigned = camera => camera.device === '';
  const controllerName = id => { const row = planController(id); return row ? showName(show, row) : id; };
  const masterController = () => device(show.master.id) ?? null, masterName = () => { const row = planController(show.master.id); return row ? showName(show, row) : ''; };

  /** The rows as the plan has them now. A row keeps its object, so a sheet that holds it goes on with it. */
  function drawRows() {
    const before = new Map(cameras.map(row => [row.id, row]));
    cameras = cameraRows(show).map(row => {
      const held = before.get(row.id), online = held?.online ?? null;
      if (!held) return row;
      for (const field of Object.keys(held)) if (!(field in row)) delete held[field];
      return Object.assign(held, row, { online });
    });
    const known = new Map(devices.map(row => [row.id, row]));
    devices.splice(0, devices.length, ...planDeviceRows(show).map(row => { const held = known.get(row.id); return { ...row, online: held?.online ?? null, ...(held?.modelCatalog ? { modelCatalog: held.modelCatalog } : {}) }; }));
    deviceOrder = orderByPlan();
    lans = [];
    for (const row of cameras) row.cameraEnabled = observed.enabled?.[row.id] ?? null;
    for (const row of cameras) row.jobs = sendState.state !== 'idle' && sendState.cameras[row.id]?.active ? 1 : 0;
  }
  // The Master and the RCPs, then the RIOs by the camera they are numbered after, then spares.
  function orderByPlan() {
    const rank = row => row.id === show.master.id ? 0 : row.kind !== 'RIO' ? 1 : row.number ? 2 : 3;
    return [...devices].sort((a, b) => rank(a) - rank(b) || (a.number ?? 1e9) - (b.number ?? 1e9) || String(a.serial).localeCompare(String(b.serial))).map(row => row.id);
  }

  // ── Edits and one Undo for all of them ──
  // Undo puts an edit back onto the plan as it is now, so what was confirmed or typed in another window meanwhile stays.
  const undoLimit = 100;
  let undoList = [], redoList = [];
  // Hubble gives ⌘Z to a message that has Undo while it shows, so one goes as soon as it isn't about the last edit.
  let undoToast = null;
  function dropUndoToast() { const held = undoToast; undoToast = null; void held?.then(toast => toast.dismiss(), () => {}); }
  function toastWithUndo(text) { const entry = undoList.at(-1); dropUndoToast(); undoToast = hubbleToast({ title: text, undo: () => { if (undoList.at(-1) === entry) undoPlan(); } }); }
  /** Takes a changed plan. `cameras` are the ids whose settings an Auto send takes. */
  function commitPlan(next, label, changed = []) {
    if (tourSampleActive) return false;
    if (samePlans(next, show)) return false;
    dropUndoToast(); clearSentNote();
    undoList = [...undoList, { label, before: show, after: next }].slice(-undoLimit);
    redoList = [];
    show = label ? remembered(next, label) : next;
    // A cell that was refused is put right by the edit that came after it.
    drawRows();
    paintRows();
    autoSend(changed);
    return true;
  }
  function putBack(entry, from, to) {
    dropUndoToast();
    if (entry.layout) { const { id, entry: { before, after } } = entry.layout; applyCameraPresentation(id, from === 'after' ? before : after); renderCameras(); rememberPage(); return; }
    show = remembered(mergeShows(from, to, show).plan, (from === entry.after ? 'Undo: ' : 'Redo: ') + entry.label);
    drawRows(); renderPlan(); rememberPage(); syncSummary();
  }
  function undoPlan() { const entry = undoList.pop(); if (!entry) return false; redoList.push(entry); putBack(entry, entry.layout ? 'after' : entry.after, entry.before); return true; }
  function redoPlan() { const entry = redoList.pop(); if (!entry) return false; undoList.push(entry); putBack(entry, entry.layout ? 'before' : entry.before, entry.after); return true; }
  /** One edit of the plan. `work` is one of the plan's own edits, which refuse what can't be and say why. */
  function editPlan(label, work, { undo = false, quiet = false } = {}) {
    if (tourSampleActive) { if (!quiet) toast(TOUR_SAMPLE_NOTICE); return TOUR_SAMPLE_NOTICE; }
    keepRows();
    let next;
    try { next = work(show); }
    catch (error) { if (!(error instanceof EditRefused)) throw error; if (!quiet) toast(error.message + '.'); return error.message; }
    if (!commitPlan(next, label)) return '';
    renderPlan(); rememberPage();
    if (undo) toastWithUndo(label);
    return '';
  }
  // Hubble's sheet asks for a step back by its own keys; the page answers for everywhere else on it.
  cameraDraftSnapshot = () => null; recordCameraDrafts = () => {};
  recordCameraHistory = (id, entry) => { undoList = [...undoList, { label: 'Layout', layout: { id, entry } }].slice(-undoLimit); redoList = []; };
  cameraHistoryStep = function(_sheet, direction) { if (!(direction === 'redo' ? redoPlan() : undoPlan())) toast(direction === 'redo' ? 'Nothing to redo' : 'Nothing to undo'); };
  root.addEventListener('keydown', event => {
    if (event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== 'z' || event.target.closest?.('input, textarea, [contenteditable="true"], table[data-hubble-sheet]')) return;
    event.preventDefault(); cameraHistoryStep('', event.shiftKey ? 'redo' : 'undo');
  });
  const historyWords = (ids, what, plan = show) => what + (ids.length === 1 ? ' camera ' + ((plan.cameras.find(row => row.id === ids[0]) ?? planCamera(ids[0]))?.number ?? '') : ' ' + ids.length + ' cameras');
  /** An edit of the rows in words: what one camera's setting was set to, or how many cameras changed. */
  function changeWords(ids, next) {
    const grew = next.cameras.length - show.cameras.length;
    if (grew || ids.length !== 1) return historyWords(ids, grew > 0 ? 'Added' : grew < 0 ? 'Deleted' : 'Changed', next);
    const was = planCamera(ids[0]), now = next.cameras.find(row => row.id === ids[0]), fields = [...(was.number !== now.number ? [['number', now.number]] : []), ...(was.name !== now.name ? [['name', now.name]] : []), ...[...new Set([...Object.keys(was.settings), ...Object.keys(now.settings)])].filter(key => JSON.stringify(was.settings[key] ?? '') !== JSON.stringify(now.settings[key] ?? '')).map(key => [key, now.settings[key]])];
    if (was.number !== now.number) return 'Camera ' + was.number + ' renumbered to ' + now.number;
    if (fields.length === 1) { const [field, value] = fields[0]; return 'Camera ' + now.number + ': ' + settingWord(field).replace(/^[A-Z](?=[a-z])/, letter => letter.toLowerCase()) + (field === 'password' ? ' changed' : value ? ' set to ' + value : ' cleared'); }
    return 'Camera ' + now.number + ': ' + listWords(fields.slice(0, 3).map(([field]) => settingWord(field).replace(/^[A-Z](?=[a-z])/, letter => letter.toLowerCase()))) + ' changed';
  }
  /** What was changed on the rows, as one edit. */
  function keepRows() {
    if (!planLoaded || tourSampleActive) return;
    const result = keptRows(show, cameras, row => ({ type: row.sourceType || (show.controllers.some(item => item.kind === 'RIO') ? '' : ''), master: show.master.autoAdd }));
    for (const { id, value, why } of result.refused) refuseCameraCell(id, 'number', value, why);
    const settings = savedPlanParts();
    let next = result.plan;
    for (const [field, value] of Object.entries(settings)) if (!samePlans(next[field], value)) next = value === undefined ? Object.fromEntries(Object.entries(next).filter(([key]) => key !== field)) : { ...next, [field]: value };
    if (!samePlans(next, show)) commitPlan(next, result.changed.length ? changeWords(result.changed, next) : '', result.changed);
    else if (result.refused.length) drawRows();
  }
  /** Numbers another camera keeps are not taken. One is asked about, since the two can trade, and several say why in their cells. */
  function withoutUsedNumbers(edits) {
    const typed = edits.filter(edit => edit.columnId === 'number' && planCamera(edit.rowId)), moving = new Set(typed.map(edit => edit.rowId));
    const used = typed.filter(edit => show.cameras.some(camera => !moving.has(camera.id) && Number(camera.number) === Number(String(edit.value).trim())));
    if (!used.length) return edits;
    if (typed.length === 1) setTimeout(() => void askNumberSwap(typed[0].rowId, String(Number(typed[0].value))), 0);
    else for (const edit of used) refuseCameraCell(edit.rowId, 'number', edit.value, 'Camera number ' + Number(edit.value) + ' is in use');
    if (typed.length > 1) setTimeout(renderCameras, 0);
    return edits.filter(edit => !used.includes(edit));
  }
  async function askNumberSwap(id, number) {
    const camera = planCamera(id), other = show.cameras.find(row => row.number === number);
    if (!camera || !other || other.id === id) return;
    if (await askFirst({ title: 'Camera number ' + number + ' is in use', message: 'Swap the two camera numbers? Camera names and IPs do not change. RIO names update to match.', confirmLabel: 'Swap ' + camera.number + ' and ' + number })) editPlan('Cameras ' + camera.number + ' and ' + number + ' swapped numbers', plan => swapNumbers(plan, id, other.id), { undo: true });
    else renderCameras();
  }
  /** What the other tabs keep in the plan. */
  function savedPlanParts() { const parts = snapshotPlan(null); return { defaults: parts.defaults, cameraLogins: parts.cameraLogins, panelPresets: parts.panelPresets }; }
  function snapshotPlan(uiState) { return { ...show, uiState, cameraLogins: savedCameraLogins(), defaults: savedDefaults() }; }
  function restoreSavedLists() { /* The Defaults and Panel settings tabs take theirs from the plan (they extend this). */ }
  /**
   * What an edit changed on the sheet without drawing it again: the cells not sent, the controller, LAN IP and REMI cells,
   * which can change with another camera's edit, and Sync.
   */
  function paintRows() {
    const byId = new Map(cameras.map(row => [row.id, row]));
    for (const cell of root.querySelectorAll('table[data-camera-device]:not([data-cv-sheet]) td[data-camera][data-column]')) {
      const row = byId.get(cell.dataset.camera), field = cell.dataset.column;
      if (!row) continue;
      cell.classList.toggle('hc-changed', row.marks.has(isAssignmentField(field) ? field : cameraField(row, field)));
      if (!['sourceType', 'source', 'lan'].includes(field)) continue;
      const markup = assignmentCell(row, field);
      if (cell.paintedMarkup !== markup) { cell.innerHTML = markup; cell.paintedMarkup = markup; icons(); }
    }
    paintSync(); renderDeviceSheet(); schedulePendingSends();
  }
  function renderPlan() { syncConnections(); syncFilter(); renderLans(); renderCameras(); }

  // remember() saves where the page is and what was changed on it. The rows come first.
  const rememberPage = remember;
  remember = function(...args) { if (!capturingUiState) keepRows(); return rememberPage(...args); };

  // ── Reading, saving and following the saved plan ──
  // The page can be open in several windows. Where each is (its tab, sorts, folds) is its own; the plan is one. An edit is on
  // screen before it is saved, one that can't be saved is taken back alone, and a plan saved elsewhere is merged in.
  const pageViewKeys = ['tab', 'openControllers', 'cameraSortByDevice', 'deviceFilter', 'scanRange'], remiViewKeys = ['panelOpen', 'byController', 'devices', 'parts', 'devicesHeight'];
  function uiStateSnapshot() { capturingUiState = true; try { return remember(); } finally { capturingUiState = false; } }
  function splitUiState(snapshot) {
    if (!snapshot?.privateContent) return { shared: snapshot ?? null, view: null };
    const { activeTab, ...modelContent } = snapshot.modelContent ?? {}, privateContent = { ...snapshot.privateContent }, view = {};
    for (const key of pageViewKeys) if (key in privateContent) { view[key] = privateContent[key]; delete privateContent[key]; }
    if (privateContent.remiView) {
      const remiView = { ...privateContent.remiView }; view.remiView = {};
      for (const key of remiViewKeys) if (key in remiView) { view.remiView[key] = remiView[key]; delete remiView[key]; }
      privateContent.remiView = remiView;
    }
    return { shared: { ...snapshot, modelContent, privateContent }, view };
  }
  const heldPlace = uiState => { const data = uiState?.privateContent; return !!data && (pageViewKeys.some(key => key in data) || remiViewKeys.some(key => key in (data.remiView ?? {}))); };
  function withPageView(uiState, view, saved = false) {
    if (!view || saved && heldPlace(uiState)) return uiState;
    const data = { revision: 6, ...(uiState?.privateContent ?? {}) };
    for (const key of pageViewKeys) if (key in view) data[key] = view[key];
    data.remiView = { ...(data.remiView ?? {}), ...(view.remiView ?? {}) };
    return { ...(uiState ?? {}), privateContent: data };
  }
  function currentPlan() { const snapshot = uiStateSnapshot(); if (!snapshot) throw new Error('Changes could not be saved'); return copyPresentation(snapshotPlan(splitUiState(snapshot).shared)); }
  let lastPageView = '', pageViewWaiting = null, pageViewWriting = false, rememberedPlace = '';
  function savePageView(view) {
    if (!view || !moduleBridge?.pageView) return;
    const text = JSON.stringify(view);
    if (text === lastPageView) return;
    lastPageView = text; pageViewWaiting = view;
    if (!pageViewWriting) void writePageView();
  }
  async function writePageView() {
    pageViewWriting = true;
    try { while (pageViewWaiting) { const view = pageViewWaiting; pageViewWaiting = null; try { await moduleBridge.pageView(view); } catch { /* The next change saves it again. */ } } }
    finally { pageViewWriting = false; }
  }
  async function readPageView() { try { const reply = await moduleBridge.pageView(null), view = reply?.view ?? null; lastPageView = JSON.stringify(view); return view; } catch { return null; } }
  let lastAttempt = null;
  // Which opening of a project the plan on the page is from. While another is being read in, the page already knows that
  // project's revision and still holds this one's plan: a save then would put this plan in place of that one.
  let showLoad = null;
  const projectMoved = new Error('Another project is being opened');
  function persistPlan(uiState) {
    if (tourSampleActive) return Promise.resolve();
    const place = splitUiState(uiState).view, placeText = JSON.stringify(place), moved = placeText !== rememberedPlace;
    rememberedPlace = placeText; savePageView(place);
    const sequence = ++saveSequence;
    if (!moved && persistence !== 'saving') { persistence = 'saving'; syncSummary(); }
    return moduleBridge.save(() => { if (moduleBridge.projectLoad !== showLoad) throw projectMoved; return lastAttempt = currentPlan(); }, undefined, undefined, () => { persistence = 'saving'; syncSummary(); }).then(() => { if (sequence === saveSequence && persistence !== 'failed') { persistence = 'saved'; syncSummary(); } }, error => {
      if (error === projectMoved) return;
      if (moduleBridge.isProjectChanged?.(error)) { void reloadOpenProject(); return; }
      // Only what could not be saved goes: what the page had when it was last saved is put onto what it has now.
      if (lastAttempt && moduleBridge.base) { show = mergeShows(lastAttempt, moduleBridge.base, show).plan; undoList = []; redoList = []; drawRows(); restoreSavedLists(show); renderPlan(); }
      if (sequence === saveSequence) { persistence = 'failed'; syncSummary(); }
      failureToast('That change could not be saved, so it was taken back.', { detail: error?.message });
    });
  }
  function typingInPage() {
    if (root.querySelector('input.hc-cell-editing') || cameraSheetEditing()) return true;
    const active = document.activeElement;
    return !!active && root.contains(active) && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT' && !['checkbox', 'radio', 'button'].includes(active.type)) && active.value !== active.defaultValue;
  }
  let savedPlanRevision, savedJournal = null, followTimer = null, followReading = false;
  const followBehind = () => savedPlanRevision !== undefined && savedPlanRevision !== moduleBridge.revision || !!savedJournal && (show.journal?.id === savedJournal.id ? show.journal.through < savedJournal.through : savedJournal.through > 0 && sendState.total > 0);
  // A send can be over before this page has what it confirmed. It shows the last step until then, or every camera would
  // read Not sent for a moment (Dec 16, 2026).
  let heldEnd = null, heldEndTimer = null;
  function hearSend(next) {
    if (next.state === 'idle' && sendingNow() && planLoaded && followBehind()) { heldEnd = next; heldEndTimer ??= setTimeout(sendOver, 4000); return; }
    clearTimeout(heldEndTimer); heldEndTimer = heldEnd = null; takeSendState(next);
  }
  function sendOver() { const next = heldEnd; clearTimeout(heldEndTimer); heldEndTimer = heldEnd = null; if (next) takeSendState(next); }
  const followWaits = () => moduleBridge.busy() || persistence === 'draft' || typingInPage();
  function scheduleFollow(wait) { if (followTimer === null) followTimer = setTimeout(followSavedPlan, wait); }
  async function followSavedPlan() {
    followTimer = null;
    if (!planLoaded || followReading || !followBehind()) return;
    if (followWaits() || moduleBridge.projectLoad !== showLoad) { scheduleFollow(120); return; }
    followReading = true;
    const held = moduleBridge.revision;
    let again = 120;
    try {
      const fresh = await moduleBridge.latest();
      if (moduleBridge.revision !== held || moduleBridge.projectLoad !== showLoad || followWaits()) return;
      const from = moduleBridge.base;
      moduleBridge.accept(fresh.plan, fresh.revision);
      if (fresh.plan) adoptSavedPlan(from, fresh.plan);
    } catch (error) { again = 2000; if (moduleBridge.isProjectChanged?.(error)) void reloadOpenProject(); }
    finally { followReading = false; if (followBehind()) scheduleFollow(again); else sendOver(); }
  }
  /** The saved plan `to`, with what this window changed since it held `from`. */
  function adoptSavedPlan(from, to) {
    if (tourSampleActive) {
      tourRealShow = to;
      if (!needsTourSampleShow(tourRealShow)) {
        tourSampleActive = false; tourRealShow = null; tourRealDeviceOnline = null;
        show = to;
        drawRows(); renderPlan(); syncSummary();
      }
      return;
    }
    keepRows();
    const held = snapshotPlan(show.uiState), merged = from ? mergeShows(from, { ...held, uiState: from.uiState }, to).plan : to;
    const lists = ['defaults', 'cameraLogins', 'panelPresets', 'savedDevices'].some(field => !samePlans(merged[field], held[field])), looks = !!to.uiState && !samePlans(from?.uiState, to.uiState);
    show = merged;
    if (lists) restoreSavedLists(show);
    const place = splitUiState(uiStateSnapshot())?.view;
    drawRows();
    if (looks) restore(withPageView(to.uiState, place));
    renderPlan(); syncSummary();
    if (!sendingNow()) clearedToRemove(sendState);
  }
  if (moduleBridge?.onMerge) moduleBridge.onMerge((from, to, conflicts) => {
    adoptSavedPlan(from, to);
    const named = item => item.id === 'plan' ? 'Defaults' : planCamera(item.id) ? 'Camera ' + planCamera(item.id).number : planController(item.id) ? controllerName(item.id) : 'A camera';
    const kept = conflicts.filter(item => !item.removed), gone = conflicts.filter(item => item.removed), words = [kept.length ? [...new Set(kept.map(named))].slice(0, 3).join(', ') + ' was also changed in another window. What you typed is kept.' : '', gone.length ? gone.length + (gone.length === 1 ? ' row you changed was' : ' rows you changed were') + ' removed in another window.' : ''].filter(Boolean).join(' ');
    if (words) toast(words);
  });
  /** A plan read whole: as the page opens, or when another project takes its place. */
  function takePlan(plan, place, opening = false) {
    const real = plan ?? emptyShow();
    if (tourSampleActive) {
      tourRealShow = real;
      if (!needsTourSampleShow(real)) {
        tourSampleActive = false; tourRealShow = null; tourRealDeviceOnline = null;
      }
    }
    show = tourSampleActive ? buildTourSampleShow(real) : real; showLoad = moduleBridge?.projectLoad ?? null; undoList = []; redoList = []; planLoaded = true; heardOnline.clear(); heardCameras.clear(); observedHeard = false;
    restoreSavedLists(show); drawRows();
    if (tourSampleActive) for (const d of devices) if (TOUR_SAMPLE_ONLINE_IDS.includes(d.id)) d.online = true;
    openControllers.clear(); if (devices[0]) openControllers.add(devices[0].id);
    syncConnections(); syncFilter(); renderLans(); renderCameras();
    const saved = withPageView(show.uiState, place, opening);
    if (saved) restore(saved);
    rememberedPlace = JSON.stringify(splitUiState(uiStateSnapshot())?.view ?? null);
    persistence = 'saved'; syncSummary(); renderResults();
  }
  async function initializeBackend() {
    try {
      const [plan, place] = await Promise.all([moduleBridge.read(), readPageView()]);
      applyCameraControlState(await moduleBridge.controlState());
      await restoreCameraChoiceCatalogs();
      takePlan(plan, place ?? { tab: 'setup' }, true);
      moduleBridge.subscribe(applyLiveState);
      void setupGuideLoadedNow();
    } catch (error) { planLoaded = false; devices.splice(0); cameras = []; lans = []; renderLans(); renderCameras(); console.error('Cyanview:', error); failureToast('Cyanview’s configuration could not be read. Close this page and open it again.'); }
    root.hidden = false; icons();
  }

  // ── Live state ──
  function controllerConnection(d) { return (cameraControlDevice(d) ? cameraControlState.controllers?.[d.id] : null) ?? null; }
  function cameraConnection(camera, controller) { const reported = cameraControlDevice(controller) ? cameraControlState.cameras?.[camera.id]?.online : null; return typeof reported === 'boolean' ? reported : controller?.online === false ? false : null; }
  const connectionNote = d => d.online == null ? 'Not checked yet' : d.online ? 'Connected at ' + (d.address || d.base) : 'Last reported offline';
  function uncheckedCount(rows, separator) { const count = rows.filter(row => row.online == null).length; return count ? separator + count + ' not checked' : ''; }
  function syncConnections() {
    if (!moduleBridge || moduleBridge.preview) return;
    let turned = false, painted = false;
    for (const d of devices) {
      if (tourSampleActive && TOUR_SAMPLE_ONLINE_IDS.includes(d.id)) {
        if (d.online !== true) { d.online = true; turned = true; }
        continue;
      }
      const was = d.online; d.online = controllerConnection(d); d.lastSeen = liveObservations[d.id]?.lastSeen || d.lastSeen; if (d.online !== was) turned = true;
    }
    const rows = new Map();
    for (const camera of cameras) { camera.online = cameraConnection(camera, device(camera.device)); rows.set(camera.id, camera); }
    root.querySelectorAll('td[data-column="control"]').forEach(cell => { const camera = rows.get(cell.dataset.camera); if (!camera) return; const markup = cameraStateCell(camera); if (paintedMarkup(cell) !== markup) { cell.innerHTML = markup; cell.paintedMarkup = markup; painted = true; } });
    if (turned) { noteChanges(); paintRows(); paintControllerDots(); painted = true; }
    if (painted) refreshCameraStates();
  }
  const manualDiscoveries = new Map(); let scanDiscoveries = [], scanErrorSaid = '';
  function mergeDiscoveries() {
    const merged = new Map();
    for (const candidate of [...scanDiscoveries, ...manualDiscoveries.values()]) merged.set(candidate.serial, { ...merged.get(candidate.serial), ...candidate });
    const next = [...merged.values()];
    if (JSON.stringify(next) === JSON.stringify(results)) return;
    results = next; renderResults();
  }
  function applyLiveState(values) {
    if (values.observations) liveObservations = values.observations;
    if (values.cameraControl) applyCameraControlState(values.cameraControl);
    applyCameraEnabledJobs(values.cameraEnabledJobs);
    if (values.observed && JSON.stringify(values.observed) !== JSON.stringify(observed)) { const enabled = JSON.stringify(observed.enabled), first = !observedHeard; observedHeard = true; observed = values.observed; noteObserved(observed, first); noteClashes(); if (enabled !== JSON.stringify(observed.enabled)) { for (const row of cameras) { row.cameraEnabled = observed.enabled?.[row.id] ?? null; paintCameraColumn(row); } } paintSync(); renderDeviceSheet(); }
    if (values.journal) savedJournal = values.journal;
    if (values.send) hearSend(values.send);
    syncConnections(); syncSummary();
    for (const candidate of values.lookupResults || []) manualDiscoveries.set(candidate.serial, candidate);
    const scan = values.discovery;
    if (scan) { scanDiscoveries = scan.results || []; scanState = scan; if (scan.error && scan.error !== scanErrorSaid) failureToast('Discovery failed on ' + scan.range, { detail: scan.error }); scanErrorSaid = scan.error || ''; }
    mergeDiscoveries();
    if ('planRevision' in values) savedPlanRevision = values.planRevision;
    if (planLoaded && followBehind()) scheduleFollow(0);
  }
  let scanState = null;

  // ── Models a camera can be given ──
  function modelChoices(camera) { const catalog = device(camera.device)?.modelCatalog; return catalog?.length ? controllerChoices('model', catalog) : everyModelChoice(); }
  function everyModelChoice() {
    const labels = [];
    for (const [key, { entries }] of cameraChoiceCatalogs) { let parts; try { parts = JSON.parse(key); } catch { continue; } if (parts?.[1] === 'Model') for (const item of entries) labels.push(String(item?.label ?? '')); }
    const groups = new Map(), seen = new Set();
    for (const option of controllerChoices('model', [...labels, ...cyanviewCameraModels].filter(label => label && label !== 'Cyan - Imported').map(label => ({ label })))) {
      if (seen.has(option.value)) continue;
      seen.add(option.value); const group = option.group ?? ''; if (!groups.has(group)) groups.set(group, []); groups.get(group).push(option);
    }
    return [...groups.values()].flat();
  }

  // A menu on a button that is drawn again with its sheet: it is made as it opens, and put away when it closes.
  let openMenu = null;
  function popMenu(anchor, label, items, groupLabels = {}, point) {
    openMenu?.dispose();
    openMenu = mountMenu({ anchor, label, groupLabels, items: items.map(({ run, disabled, ...item }) => ({ ...item, ...(disabled ? { disabledReason: typeof disabled === 'string' ? disabled : 'Not now' } : {}), onSelect: () => setTimeout(run, 0) })), onError: error => console.error('Cyanview:', error) });
    openMenu.open(point);
  }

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
  // Camera Control Enabled is on no sheet, so neither are its count, Single switch and Enable all (asked Dec 15, 2026:
  // "remove them ... just from the page"). The setting, its paint and its sends stay; these draw nothing.
  const cameraControlOnPage=false;
  function cameraControlCount(d){
    if(!cameraControlOnPage||!cameraControlDevice(d))return '';
    return '<span class="hc-controller-camera-count" data-control-count="'+esc(d.id)+'">'+cameraControlCountMarkup(d.id,cameraControlFlags())+'</span>';
  }
  function cameraControlTools(d){
    if(!cameraControlOnPage||!cameraControlDevice(d))return '';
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
    cameraControlState=state;paintCameraControl();syncConnections();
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
      cameraControlDrafts.delete(requestId);paintCameraControl();failureToast(error.message||'Cyanview camera selection could not be saved');
      try{applyCameraControlState(await moduleBridge.controlState());}catch{}
    });
  }
  function editCameraControl(edits){
    const mutations=[];
    for(const {rowId,columnId,value}of edits){
      const camera=cameras.find(row=>row.id===rowId);
      if(!camera||camera.deleting||!cameraControlDevice(device(camera.device)))continue;
      // A value that is not TRUE or FALSE stays in its cell, red, with why; the rest of the paste goes in.
      try{mutations.push({kind:'camera',controllerId:camera.device,cameraId:camera.id,enabled:controlBoolean(value)});}
      catch(error){refuseCameraCell(rowId,columnId,value,error.message);}
    }
    if(mutations.length)submitCameraControl(mutations);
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

  // ── Devices: a sheet of the controllers, as lanes (the mock-up the owner approved, Dec 15, 2026) ──
  // One table on Hubble's grid. Device says which controller it is, Network its addresses, Assignment its cameras and what
  // REMI sends it, and Status whether it has what the plan says. What is used rarely is in the side panel behind the
  // gear (ui-controller-panel.js). Names are never sent to a controller, so a name never says Not sent.
  let selectedDeviceId = '';
  const deviceSheet = { sort: null, widths: {}, kept: {}, hidden: [], closed: {} };
  const deviceLanes = [
    { id: 'device', label: 'Device', columns: [['number', '#', 44], ['name', 'Name', 150], ['serial', 'Serial', 166], ['status', 'Status', 96]] },
    { id: 'network', label: 'Network', columns: [['lan', 'LAN IP', 126], ['additional', 'Additional', 104], ['connection', 'Connection IP', 158]] },
    { id: 'assignment', label: 'Assignment', columns: [['cameras', 'Cameras', 200], ['remi', 'REMI', 150]] },
    { id: 'state', label: 'Status', columns: [['sync', 'Sync', 220], ['settings', '', 40]] },
  ];
  // The number and name always stay, and are frozen as the sheet scrolls sideways. The gear is no cell of the grid.
  const deviceFixed = new Set(['number', 'name', 'settings']), deviceKeptDefault = { device: ['status'], network: ['lan'], assignment: ['cameras'], state: ['sync'] };
  const deviceKept = lane => deviceSheet.kept[lane] ?? deviceKeptDefault[lane], laneOpen = lane => !deviceSheet.closed[lane];
  const deviceColumnLabel = id => deviceLanes.flatMap(lane => lane.columns).find(column => column[0] === id)?.[1] || 'Settings';
  function saveDeviceSheet() { return JSON.parse(JSON.stringify(deviceSheet)); }
  function restoreDeviceSheet(saved) {
    const known = new Set(deviceLanes.flatMap(lane => lane.columns.map(column => column[0]))), names = list => Array.isArray(list) ? list.filter(id => known.has(id)) : [];
    deviceSheet.sort = known.has(saved?.sort?.field) ? { field: saved.sort.field, direction: saved.sort.direction === 'desc' ? 'desc' : 'asc' } : null;
    deviceSheet.widths = Object.fromEntries(Object.entries(saved?.widths ?? {}).filter(([id, width]) => known.has(id) && Number.isFinite(width) && width >= 36 && width <= 640));
    deviceSheet.hidden = names(saved?.hidden);
    deviceSheet.kept = Object.fromEntries(deviceLanes.filter(lane => Array.isArray(saved?.kept?.[lane.id])).map(lane => [lane.id, names(saved.kept[lane.id])]));
    deviceSheet.closed = Object.fromEntries(deviceLanes.filter(lane => saved?.closed?.[lane.id] === true).map(lane => [lane.id, true]));
  }
  /** The columns drawn now, each with its lane, and a gap of bare sheet before every lane after the first. */
  function deviceColumns(gaps = false) {
    const out = [];
    for (const lane of deviceLanes) {
      const shown = lane.columns.filter(([id]) => deviceFixed.has(id) || !deviceSheet.hidden.includes(id) && (laneOpen(lane.id) || deviceKept(lane.id).includes(id)));
      // A lane told to keep nothing is still there to open.
      const mine = (shown.some(([id]) => id !== 'settings') ? shown : [[lane.id + ':none', '', 130], ...shown]).map(([id, label, width]) => ({ id, label, width: deviceSheet.widths[id] ?? widthAtText(width, pageTextSize()), lane: lane.id, blank: id.endsWith(':none') }));
      if (gaps && out.length) out.push({ id: 'gap:' + lane.id, gap: true, width: 12 });
      out.push(...mine);
    }
    return out;
  }
  // ── The rows ──
  const ipOf = address => String(address ?? '').split('/')[0];
  const shortName = serial => ({ RIO: 'RIO ', RCP: 'RCP ' }[String(serial).slice(3, 6).toUpperCase()] ?? 'Gateway ') + shortSerial(serial);
  function deviceSortValue(row, field) {
    const d = device(row.id);
    return String({ number: controllerNumber(show, row) ?? '', name: showName(show, row), serial: row.serial, status: d?.online ? '1' : d?.online === false ? '2' : '3', lan: ipOf(lanOf(show, row)), additional: row.extraLans.length || '', connection: hubbleAddress(row), cameras: camerasOn(show, row.id).map(camera => camera.number).join(' '), remi: receivesCount(row) ?? '', sync: controllerSync(row).text }[field] ?? '');
  }
  const receivesCount = row => row.kind === 'RIO' || row.spare ? null : show.cameras.filter(camera => hostOf(show, camera)?.serial && hostOf(show, camera).id !== row.id && (row.id === show.master.id ? camera.master : camera.rcps.includes(row.id))).length;
  function deviceGroups() {
    const rank = row => controllerNumber(show, row) ?? 1e9, used = row => row.kind === 'RIO' ? camerasOn(show, row.id).length > 0 : !row.spare, sort = deviceSheet.sort;
    const rows = show.controllers.filter(row => row.serial).map(row => ({ row, value: sort ? deviceSortValue(row, sort.field) : '' })).sort((a, b) => {
      const by = sort ? !a.value || !b.value ? Number(!a.value) - Number(!b.value) : (sort.direction === 'desc' ? -1 : 1) * a.value.localeCompare(b.value, undefined, { numeric: true, sensitivity: 'base' }) : 0;
      return by || Number(b.row.id === show.master.id) - Number(a.row.id === show.master.id) || rank(a.row) - rank(b.row) || a.row.serial.localeCompare(b.row.serial);
    }).map(item => item.row), of = keep => rows.filter(keep), found = foundControllers().filter(row => !ignoredControllers.has(row.serial));
    const groups = [
      { id: 'found', label: 'Found on the network', note: found.length + ' · not added', found },
      { id: 'rcps', label: 'Master and RCPs', rows: of(row => row.kind !== 'RIO' && used(row)) },
      { id: 'rios', label: 'RIOs', note: ' · named by camera number', rows: of(row => row.kind === 'RIO' && used(row)) },
      { id: 'spares', label: 'Spares', note: ' · unassigned', rows: of(row => !used(row)) },
    ];
    return groups.filter(group => (group.found ?? group.rows).length).map(group => ({ ...group, subLabel: group.found ? group.note : group.rows.length + (group.note ?? '') }));
  }
  /** What a controller's own row says of its addresses, its cameras and what is still to come off it. */
  // A controller that has just started is why its cameras are off, so it is said for ten minutes.
  const systemOf = id => cameraControlState.systems?.[id] ?? null, minutesUp = id => { const at = systemOf(id)?.startedAt; return at ? Math.max(0, Math.floor((Date.now() - at) / 60000)) : null; };
  const restartedAgo = id => { const up = minutesUp(id); return device(id)?.online && up !== null && up < 10 ? 'Restarted ' + (up < 1 ? 'less than a minute' : up + ' min') + ' ago' : ''; };
  const controllerConnectionText = d => restartedAgo(d?.id) ? 'Restarted' : connectionText(d?.online);
  setInterval(() => { if (show.controllers.some(row => { const up = minutesUp(row.id); return up !== null && up < 12; })) { renderDeviceSheet(); paintSidePanel(); } }, 30000);
  function controllerSync(row) {
    const waits = device(row.id)?.online === false, step = sendState.controllers[row.id], working = Object.entries(sendState.cameras).filter(([id]) => planCamera(id) && hostOf(show, planCamera(id))?.id === row.id), busy = working.find(([, at]) => at.active);
    if (step?.active) return { text: step.text, tone: 'go' };
    if (busy) return { text: 'Configuring camera ' + planCamera(busy[0]).number + (working.length > 1 ? ' · ' + (working.length - 1) + ' queued' : ''), tone: 'go' };
    if (sendState.failed[row.id]) return { text: whyWords(sendState.failed[row.id]), tone: 'bad' };
    const clash = lanClashOf(row.id) ?? typedTwice(show, row);
    if (clash) return { text: 'Same LAN IP as ' + clash.other, tone: 'bad' };
    const swap = waitingSwap();
    if (swap && (swap.a === row.id || swap.b === row.id)) return { text: swap.short, tone: 'wait' };
    const removals = show.removals.filter(item => item.controller === row.id), moved = show.cameras.some(camera => hostOf(show, camera)?.id === row.id && cameraDifference(show, camera).place), own = pendingGroups.some(group => group.id === 'controller:' + row.id);
    if (removals.length && waits) return { text: removals.length === 1 ? 'Camera ' + removals[0].number + ' deletion pending' : removals.length + ' deletions pending', tone: 'wait' };
    if (row.clearFirst && waits) return { text: 'Clears when online', tone: 'wait' };
    if (own || removals.length || moved) return waits ? { text: 'Waiting for controller', tone: 'wait' } : { text: 'Not sent', tone: 'wait' };
    const there = observed.existing?.[row.id]?.length ?? 0;
    if (there) return { text: countOf(there, 'existing camera'), tone: 'ask' };
    return { text: row.kind === 'RIO' && !camerasOn(show, row.id).length || row.spare ? 'No cameras' : 'In sync', tone: 'ok' };
  }
  /** Two RIOs that are to trade places while one of them isn't there. */
  function waitingSwap() {
    for (const camera of show.cameras) {
      const a = camera.confirmed?.controller, b = hostOf(show, camera)?.id;
      if (!a || !b || a === b || planController(a)?.kind !== 'RIO' || planController(b)?.kind !== 'RIO') continue;
      const back = show.cameras.find(other => other.confirmed?.controller === b && hostOf(show, other)?.id === a);
      const off = [a, b].find(id => device(id)?.online === false);
      if (!off || !back && camerasOn(show, a).length) continue;
      if (!back) continue;
      const name = id => spokenName(show, planController(id)), started = show.cameras.some(other => [a, b].includes(hostOf(show, other)?.id) && other.confirmed?.controller === hostOf(show, other)?.id) || sendState.state !== 'idle' && sendState.done > 0;
      return { a, b, off, short: started ? 'Swap interrupted' : 'Waiting for ' + name(off), text: name(a) + ' and ' + name(b) + (started ? ': swap interrupted. Resumes when ' + name(off) + ' is online' : ': swap waiting for ' + name(off)) };
    }
    return null;
  }
  function deviceLanChanged(row) {
    const ids = (pendingGroups.find(item => item.id === 'controller:' + row.id)?.lines ?? []).map(line => line.id), at = part => ids.filter(id => id.includes(part)).map(id => id.slice(id.indexOf(part) + part.length)), added = at(':lan+:'), gone = at(':lan-:'), main = lanOf(show, row);
    const lan = added.includes(main) || !main && gone.length > 0;
    return { lan, additional: row.extraLans.some(item => added.includes(item.address)) || !lan && gone.length > 0 };
  }
  // ── What each cell holds, as Hubble's grid asks for it ──
  const deviceRefused = new Map();
  function deviceModel(row, column) {
    const d = device(row.id), text = (value, more = {}) => ({ value: String(value ?? ''), ...more }), only = value => ({ value: String(value ?? ''), readOnly: true });
    switch (column) {
      case 'number': return row.kind === 'RIO' || row.spare ? only(controllerNumber(show, row)) : text(controllerNumber(show, row));
      case 'name': return row.kind === 'RIO' && !camerasOn(show, row.id).length || row.spare ? only('Spare') : text(showName(show, row));
      case 'serial': return { ...only(row.serial), identifies: true };
      case 'status': return { status: { tone: d?.online ? 'healthy' : 'off', text: controllerConnectionText(d) }, value: controllerConnectionText(d) };
      case 'lan': return controllerNumber(show, row) === null || row.spare ? only('') : text(ipOf(lanOf(show, row)));
      case 'additional': return only(row.extraLans.length ? '+' + row.extraLans.length : '');
      case 'connection': return only(hubbleAddress(row));
      case 'cameras': return only(deviceCamerasText(row));
      case 'remi': { const count = receivesCount(row); return only(count === null ? '' : 'Receives ' + countOf(count, 'camera')); }
      case 'sync': return only(controllerSync(row).text);
      default: return null;
    }
  }
  const deviceCamerasText = row => { const on = camerasOn(show, row.id); return on.length > 2 ? listWords(on.map(camera => camera.number)) : on.map(camera => camera.number + ' · ' + camera.name).join(', '); };
  const deviceHost = () => $('device-sheet') ?? $('devices-work');
  const deviceCellAt = ({ rowId, columnId }) => deviceHost()?.querySelector('td[data-hubble-row="' + CSS.escape(rowId) + '"][data-hubble-column="' + CSS.escape(columnId) + '"]') ?? null;
  function deviceGridCell(address) {
    const row = planController(address.rowId), model = row && deviceCellAt(address) && deviceModel(row, address.columnId);
    if (!model) return null;
    const cell = { ...model }, d = device(row.id), offline = d?.online === false, key = row.id + ':' + address.columnId, changed = deviceLanChanged(row);
    if (offline && ['connection', 'cameras', 'remi', 'additional'].includes(address.columnId)) cell.stale = { reason: spokenName(show, row) + ' is offline' };
    if (address.columnId === 'lan' && changed.lan || address.columnId === 'additional' && changed.additional) cell.notSent = offline ? { waitingFor: spokenName(show, row) } : true;
    if (address.columnId === 'lan' && cell.value) { const holder = addressHolder(show, cell.value, { controller: row.id, camera: '' }); if (holder) cell.invalid = cell.value + ' is already assigned to ' + holder; else if (!ipv4(cell.value)) cell.invalid = 'Not an IP address'; else { const warn = offCameraNetwork(cell.value); if (warn) cell.attention = warn; } }
    const refused = deviceRefused.get(key);
    if (refused) { if (refused.over === model.value) return { ...cell, value: refused.text, invalid: refused.reason }; deviceRefused.delete(key); }
    return cell;
  }
  /** A LAN IP the cameras can't be reached from: none of them is on its network. */
  function offCameraNetwork(address) {
    const ips = show.cameras.map(camera => String(camera.settings.ip ?? '')).filter(ipv4), net = text => text.split('.').slice(0, 2).join('.');
    return ips.length && !ips.some(ip => net(ip) === net(address)) ? address + ' is not on the camera network (' + net(ips[0]) + '.x.x). The controller cannot reach the cameras.' : '';
  }
  function commitDeviceEdits({ edits }) {
    let next = show; const said = [];
    for (const { rowId, columnId, value } of edits) {
      const row = next.controllers.find(item => item.id === rowId), text = String(value ?? '').trim();
      if (!row) continue;
      deviceRefused.delete(rowId + ':' + columnId);
      try {
        if (columnId === 'name') { if (row.kind !== 'RIO' && edits.length === 1 && text && text !== showName(show, row)) { void askRenameController(row, text); renderDeviceSheet(); return; } next = renameController(next, rowId, text); said.push(spokenName(show, row) + ' renamed'); }
        else if (columnId === 'number') { next = numberController(next, rowId, Number(text)); said.push(showName(show, row) + ' renumbered to ' + text); }
        else if (columnId === 'lan') { if (text && !ipv4(ipOf(text))) throw new EditRefused('Not an IP address'); next = setLan(next, rowId, text); said.push((row.kind === 'RIO' ? spokenName(show, row) : showName(show, row)) + ': LAN IP set to ' + (text || 'Defaults')); }
      } catch (error) { if (!(error instanceof EditRefused)) throw error; deviceRefused.set(rowId + ':' + columnId, { text, reason: error.message, over: deviceModel(row, columnId)?.value ?? '' }); }
    }
    if (!samePlans(next, show)) editPlan(said.length > 1 ? countOf(said.length, 'controller setting') + ' changed' : said[0], () => next);
    else renderDeviceSheet();
  }
  async function askRenameController(row, name) {
    const was = showName(show, row);
    if (await askFirst({ title: 'Rename ' + was + ' to ' + name + '?', message: 'Button Matrix keys that reference ' + was + ' are updated automatically.', confirmLabel: 'Rename' })) editPlan(was + ' renamed to ' + name, plan => renameController(plan, row.id, name), { undo: true });
  }
  // ── Drawing it ──
  function deviceFrozen(column, columns) {
    if (!['number', 'name'].includes(column.id)) return ['', ''];
    const left = column.id === 'name' ? columns[0].width : 0;
    return [' data-hubble-frozen' + (column.id === 'name' ? '="edge"' : ''), '--hubble-frozen-left:' + left + 'px'];
  }
  const laneSlot = key => '<div data-device-slot="' + esc(key) + '"></div>';
  function deviceMarkup() {
    const columns = deviceColumns(true), gap = tag => '<' + tag + ' aria-hidden="true" ' + SPREADSHEET_LANE_ATTRIBUTES.gap + (tag === 'th' ? ' data-hubble-pinned' : '') + '></' + tag + '>', spans = deviceLanes.map(lane => ({ ...lane, count: columns.filter(column => column.lane === lane.id).length }));
    const sort = deviceSheet.sort, names = columns.map(column => {
      if (column.gap) return '<th aria-hidden="true" ' + SPREADSHEET_LANE_ATTRIBUTES.gap + ' data-hubble-pinned style="--hubble-sheet-pinned-top:var(--hubble-lane-header-height)"></th>';
      const [mark, style] = deviceFrozen(column, columns), active = sort?.field === column.id;
      return '<th scope="col" data-hubble-column-heading data-device-header="' + column.id + '" data-hubble-column="' + column.id + '"' + mark + ' data-hubble-pinned style="--hubble-sheet-pinned-top:var(--hubble-lane-header-height);' + style + '">' + (column.label ? '<button type="button" class="hc-sort-heading" data-hubble-sort="' + (active ? sort.direction === 'asc' ? 'ascending' : 'descending' : 'none') + '" data-hubble-key="sort-devices:' + column.id + '" data-device-sort="' + column.id + '">' + esc(column.label) + '</button>' : '<span class="hc-visually-hidden">' + (column.blank ? '' : 'Settings') + '</span>') + '</th>';
    }).join('');
    const line = (row, draw, attributes) => '<tr ' + attributes + '>' + columns.map(column => { if (column.gap) return gap('td'); const [mark, style] = deviceFrozen(column, columns); return draw(column, mark + (style ? ' style="' + style + '"' : '')); }).join('') + '</tr>';
    // What an offline controller's row shows faded: what it is, not what is said about it.
    const fades = new Set(['number', 'name', 'serial', 'lan']);
    const own = row => {
      const d = device(row.id), sync = controllerSync(row), spare = row.spare || row.kind === 'RIO' && !camerasOn(show, row.id).length, drag = row.kind === 'RIO' ? ' data-drag-controller="' + esc(row.id) + '"' : '';
      return line(row, (column, mark) => {
        const id = esc(row.id), cell = (content, classes = '', more = '') => '<td data-hubble-row="' + id + '" data-hubble-column="' + column.id + '"' + mark + (classes || fades.has(column.id) ? ' class="' + (fades.has(column.id) ? 'cv-fades ' : '') + classes + '"' : '') + more + '>' + content + '</td>', refused = deviceRefused.get(row.id + ':' + column.id), value = deviceModel(row, column.id)?.value ?? '';
        if (refused) return cell(sheetText(refused.text));
        if (column.blank) return '<td' + mark + '></td>';
        switch (column.id) {
          case 'settings': return '<td' + mark + ' class="cv-gear"><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="controller-settings:' + id + '" data-action="controller-settings" data-device-id="' + id + '" aria-label="' + esc('Settings for ' + showName(show, row)) + '" data-hubble-tip="Controller settings">' + icon('settings-2') + '</button></td>';
          case 'number': return cell(sheetText(value), row.kind === 'RIO' ? 'cv-quiet' : '', row.kind === 'RIO' && value ? ' data-hubble-tip="RIO number follows its camera"' : '');
          case 'name': return cell('<span class="cv-device-name">' + sheetText(value) + '</span>' + (row.id === show.master.id ? '<span data-hubble-tag data-tone="healthy">Master</span>' : ''), row.name ? '' : 'cv-quiet', row.name || spare ? '' : ' data-hubble-tip="Named automatically from Defaults. Type to override."');
          case 'serial': return cell('<span' + drag + '>' + esc(row.serial) + '</span>', '', ' data-drop-controller="' + id + '"');
          case 'status': return cell(esc(controllerConnectionText(d)), '', restartedAgo(row.id) ? ' data-hubble-tip="' + esc(restartedAgo(row.id)) + '"' : '');
          case 'connection': return cell(pageLink(value, spokenName(show, row)) + (row.hubbleIp ? ' <small>custom</small>' : ''), row.hubbleIp ? '' : 'cv-quiet', row.hubbleIp || row.remiIp ? ' data-hubble-tip="' + esc('Custom. REMI uses ' + (row.remiIp || row.hubbleIp)) + '"' : '');
          // The address it has now, beside one that can be typed over.
          case 'lan': return cell(sheetText(value) + (row.confirmed?.lans.some(lan => ipOf(lan.address) === value) ? pageOpener(value, spokenName(show, row)) : ''));
          case 'additional': return cell(value ? '<button type="button" class="cv-cell-link" tabindex="-1" data-action="controller-settings" data-device-id="' + id + '">' + value + '</button>' : sheetText(''), 'cv-quiet');
          case 'cameras': return cell(spare && row.kind === 'RIO' ? '<button type="button" class="cv-cell-link cv-dim" tabindex="-1" data-action="assign-camera" data-device-id="' + id + '">Assign a camera</button>' : spare ? '<button type="button" class="cv-cell-link cv-dim" tabindex="-1" data-action="assign-camera" data-device-id="' + id + '">Assign</button>' : sheetText(value), 'cv-quiet');
          case 'sync': return cell('<span class="cv-sync" data-tone="' + sync.tone + '"><span>' + esc(sync.text) + '</span></span>');
          default: return cell(sheetText(value), column.id === 'lan' ? '' : 'cv-quiet');
        }
      }, 'data-device-row="' + esc(row.id) + '"' + (d?.online === false ? ' data-stale' : '') + (row.id === selectedDeviceId ? ' data-selected' : ''));
    };
    const there = row => { const left = row.left?.length ?? row.existing?.length; return left ? countOf(left, 'existing camera') : ''; };
    const found = row => line(row, (column, mark) => {
      const id = esc(row.id), cell = (content, more = '') => '<td' + mark + more + '>' + content + '</td>', drag = /^CY-RIO-/i.test(row.serial) ? ' data-drag-found="' + id + '"' : '';
      switch (column.id) {
        case 'name': return cell('<span data-hubble-tag data-tone="healthy">Found</span>');
        case 'serial': return cell('<span' + drag + '>' + esc(row.serial) + '</span>');
        case 'status': return cell(status(true));
        case 'connection': return cell(pageLink(row.address || row.base || '', shortName(row.serial)), ' class="cv-quiet"');
        case 'cameras': return cell('<button type="button" data-hubble-button="other" data-hubble-key="add-found:' + id + '" data-action="add-found" data-found-id="' + id + '">Add…</button> <button type="button" data-hubble-button="quiet" data-hubble-key="ignore-found:' + id + '" data-action="ignore-found" data-serial="' + esc(row.serial) + '">Ignore</button>', ' class="cv-buttons"');
        case 'remi': return cell(esc(there(row)), ' class="cv-quiet"');
        case 'sync': return cell('<span class="cv-sync" data-tone="ok"><span>Not added</span></span>');
        case 'number': case 'lan': case 'additional': return cell('<span data-hubble-cell-empty></span>', ' class="cv-quiet"');
        default: return cell('');
      }
    }, 'data-device-found="' + esc(row.id) + '"');
    const groups = deviceGroups();
    if (!groups.length) return '<div class="cv-empty"><b>No controllers yet</b><span>Discovered and added controllers appear here. Cameras can be planned first.</span><div><button type="button" data-hubble-button="other" data-hubble-key="discover-first" data-action="add-controller">' + icon('search') + 'Discover controllers</button></div></div>';
    return '<div class="hc-sheet cv-sheet-fill"><div class="hc-scroll" data-hubble-sheet-scroll data-hubble-lanes><table class="hc-grid cv-devices" role="grid" data-hubble-sheet data-device-sheet aria-label="Devices" style="width:' + columns.reduce((sum, column) => sum + column.width, 0) + 'px"><colgroup>' + columns.map(column => '<col style="width:' + column.width + 'px">').join('') + '</colgroup><thead><tr>' + spans.map((lane, index) => (index ? gap('th') : '') + '<th scope="colgroup" data-hubble-lane-header data-hubble-pinned data-device-group-header="' + lane.id + '" colspan="' + lane.count + '">' + laneSlot('header:' + lane.id) + '</th>').join('') + '</tr><tr>' + names + '</tr></thead><tbody>' +
      groups.map(group => '<tr data-device-section="' + group.id + '"><td colspan="' + columns.length + '" ' + SPREADSHEET_LANE_ATTRIBUTES.heading + '>' + laneSlot('heading:' + group.id) + (group.id === 'found' && group.found.length > 1 ? '<button type="button" class="cv-add-all" data-hubble-button="quiet" data-hubble-key="add-all-found" data-action="add-all-found">Add all as spares</button>' : '') + '</td></tr>' + (group.found ? group.found.map(found) : group.rows.map(own)).join('')).join('') + '</tbody></table></div></div>';
  }
  // Hubble's own pieces (each lane's header, the line over each group) are made once and put into each new drawing.
  const devicePieces = new Map();
  function devicePiece(key) {
    const [type, id] = key.split(':'), piece = { slot: document.createElement('div'), controls: null, gone: false };
    const keep = mounted => { if (piece.gone) mounted.dispose(); else { piece.controls = mounted; mounted.refresh(); } };
    if (type === 'heading') void mountSpreadsheetLaneHeading({ root: piece.slot, getHeading: () => { const group = deviceGroups().find(item => item.id === id); return { label: group?.label ?? '', subLabel: group?.subLabel ?? '' }; } }).then(keep, () => {});
    else void mountSpreadsheetColumnGroup({ root: piece.slot, getGroup: () => deviceLaneGroup(id), onChange(next) { deviceSheet.closed = { ...deviceSheet.closed, [id]: !next.expanded }; deviceSheet.kept = { ...deviceSheet.kept, [id]: [...next.collapsedColumnIds] }; redrawDevices(); }, onError: error => sheetProblem(error, sheetHitProblem('Devices')) }).then(keep, () => {});
    return piece;
  }
  function deviceLaneGroup(id) {
    const lane = deviceLanes.find(item => item.id === id), columns = lane.columns.filter(([column]) => !deviceFixed.has(column) && !deviceSheet.hidden.includes(column)).map(([column, label]) => ({ id: column, label }));
    return { id, label: lane.label, columns, expanded: laneOpen(id), collapsedColumnIds: deviceKept(id).filter(column => columns.some(item => item.id === column)) };
  }
  let deviceGrid = null, deviceView = null, deviceResize = null, deviceColumnsMenu = null, deviceMounting = null, deviceTyping = false, deviceDrawLate = false;
  function redrawDevices() { renderDeviceSheet(); deviceColumnsMenu?.refresh?.(); remember(); }
  function renderDeviceSheet() {
    const host = deviceHost();
    if (!host || !planLoaded) return;
    // A cell being typed in keeps its sheet under it. What changed meanwhile is drawn as it closes.
    if (deviceTyping) { deviceDrawLate = true; return; }
    const markup = deviceMarkup();
    if (host.paintedMarkup === markup) { deviceGrid?.refresh(); paintSidePanel(); return; }
    const scroll = host.querySelector('.hc-scroll'), made = document.createElement('template');
    host.paintedMarkup = markup; made.innerHTML = markup;
    const table = scroll?.querySelector('table'), fresh = made.content.querySelector('table');
    if (table && fresh) { /* Only the width: Hubble keeps the sheet's text size on the same element. */ table.style.width = fresh.style.width; table.replaceChildren(...fresh.childNodes); }
    else { dropDeviceGrid(); host.replaceChildren(made.content); }
    icons();
    const now = host.querySelector('table'), seen = new Set();
    if (now) {
      markDeviceLanes(now);
      for (const place of now.querySelectorAll('[data-device-slot]')) { const key = place.dataset.deviceSlot, piece = devicePieces.get(key) ?? devicePiece(key); seen.add(key); devicePieces.set(key, piece); place.replaceWith(piece.slot); }
      if (!deviceMounting) deviceMounting = mountDeviceGrid(now);
    }
    for (const [key, piece] of devicePieces) if (seen.has(key)) piece.controls?.refresh(); else { piece.gone = true; piece.controls?.dispose(); devicePieces.delete(key); }
    deviceResize?.refresh(); deviceGrid?.refresh(); deviceView?.refresh?.();
    paintSidePanel();
  }
  const paintDeviceSheet = renderDeviceSheet;
  function markDeviceLanes(table) {
    const columns = deviceColumns(true), gaps = new Set(columns.flatMap((column, index) => column.gap ? [index] : [])), rows = [...table.rows], group = row => !row || !!row.querySelector('[' + SPREADSHEET_LANE_ATTRIBUTES.heading + ']');
    for (const [at, row] of rows.entries()) {
      if (group(row)) continue;
      let index = 0;
      for (const cell of row.cells) {
        const span = cell.colSpan || 1;
        if (!(gaps.has(index) && span === 1)) cell.setAttribute(SPREADSHEET_LANE_ATTRIBUTES.cell, [index === 0 || gaps.has(index - 1) ? 'start' : '', index + span >= columns.length || gaps.has(index + span) ? 'end' : '', at === 0 ? 'top' : '', at === rows.length - 1 ? 'bottom' : ''].filter(Boolean).join(' '));
        index += span;
      }
    }
  }
  function dropDeviceGrid() { forgetSheetTextSize(deviceGrid); deviceGrid?.dispose(); deviceView?.dispose?.(); deviceResize?.dispose(); deviceGrid = deviceView = deviceResize = deviceMounting = null; }
  async function mountDeviceGrid(table) {
    const viewport = table.closest('.hc-scroll'), mine = {}, live = () => table.isConnected;
    mountDeviceGrid.now = mine;
    try {
      const view = mountSpreadsheetViewport({ root: table, viewport, sheet: sheetZoomName('devices'), zoomControl: viewBody.querySelector('[data-sheet-zoom="devices"]') ?? undefined, getFrozen: () => frozenCellsOf(table), onZoom(ratio) { mine.scale = ratio; deviceGrid?.refresh(); deviceResize?.refresh(); } });
      const grid = await mountSpreadsheetControls({ root: table, viewport, extendedEditing: true, cellStates: true, cellEditor: true, textSize: pageTextSize(),
        getRows: () => [...table.querySelectorAll('tr[data-device-row]')].map(row => row.dataset.deviceRow),
        getColumns: () => deviceColumns().filter(column => !column.blank && column.id !== 'settings').map(column => ({ id: column.id, label: deviceColumnLabel(column.id), fill: ['number', 'name', 'lan'].includes(column.id) ? 'series' : 'copy' })),
        getCell: deviceGridCell, onEdit: commitDeviceEdits, onHistory(direction) { cameraHistoryStep('', direction); },
        onEditStart() { deviceTyping = true; }, onEditEnd() { deviceTyping = false; if (deviceDrawLate) { deviceDrawLate = false; setTimeout(renderDeviceSheet, 0); } },
        onSelection(address) { if (address && address.rowId !== selectedDeviceId) selectedDeviceId = address.rowId; },
        onError: error => sheetProblem(error, sheetHitProblem('Devices')) });
      if (!live() || mountDeviceGrid.now !== mine) { grid.dispose(); void view.then(item => item.dispose(), () => {}); return; }
      deviceGrid = grid; followSheetTextSize(grid, table); grid.refresh();
      deviceView = await view;
      deviceResize = await mountSpreadsheetResize({ root: table, viewport, getScale: () => mine.scale ?? 1,
        getItems: () => [...table.querySelectorAll('th[data-device-header]')].filter(head => head.dataset.deviceHeader !== 'settings' && !head.dataset.deviceHeader.includes(':')).map(head => ({ id: head.dataset.deviceHeader, header: head, axis: 'column', label: deviceColumnLabel(head.dataset.deviceHeader), size: head.offsetWidth, min: 36, max: 640 })),
        onResize({ id }, size) { deviceSheet.widths = { ...deviceSheet.widths, [id]: Math.round(size) }; redrawDevices(); } });
      mountDeviceColumns();
    } catch (error) { sheetProblem(error, sheetNotSetUp('Devices')); }
  }
  function mountDeviceColumns() {
    const place = root.querySelector('[data-part-head="devices"] [data-device-columns]');
    if (!place || deviceColumnsMenu) return;
    deviceColumnsMenu = {};
    const laneOf = id => deviceLanes.find(lane => lane.columns.some(column => column[0] === id)), show_ = changes => { const hidden = new Set(deviceSheet.hidden); for (const { id, visible } of changes) for (const column of String(id).startsWith('lane:') ? deviceLaneGroupAll(id.slice(5)) : [id]) if (visible) hidden.delete(column); else hidden.add(column); deviceSheet.hidden = [...hidden]; redrawDevices(); };
    const deviceLaneGroupAll = id => deviceLanes.find(lane => lane.id === id).columns.map(column => column[0]).filter(column => !deviceFixed.has(column));
    void mountSpreadsheetColumnEditor({ root: place, getItems: () => deviceLanes.map(lane => ({ id: 'lane:' + lane.id, label: lane.label, expanded: laneOpen(lane.id), fields: lane.columns.filter(([id]) => !deviceFixed.has(id)).map(([id, label]) => ({ id, label, visible: !deviceSheet.hidden.includes(id), shownWhenCollapsed: deviceKept(lane.id).includes(id) })) })),
      onVisibilityChange: (id, visible) => show_([{ id, visible }]), onVisibilityChanges: show_,
      onExpandedChange(id, expanded) { deviceSheet.closed = { ...deviceSheet.closed, [String(id).slice(5)]: !expanded }; redrawDevices(); },
      onShownWhenCollapsedChanges(changes) { for (const { id, shownWhenCollapsed } of changes) { const lane = laneOf(id)?.id; if (lane) deviceSheet.kept = { ...deviceSheet.kept, [lane]: shownWhenCollapsed ? [...new Set([...deviceKept(lane), id])] : deviceKept(lane).filter(column => column !== id) }; } redrawDevices(); },
    }).then(controls => { deviceColumnsMenu = controls; }, error => { deviceColumnsMenu = null; sheetProblem(error, sheetNotSetUp('Devices')); });
  }
  root.addEventListener('click', event => {
    const field = event.target.closest?.('[data-device-sort]')?.dataset.deviceSort;
    if (!field) return;
    deviceSheet.sort = deviceSheet.sort?.field === field ? deviceSheet.sort.direction === 'asc' ? { field, direction: 'desc' } : null : { field, direction: 'asc' };
    redrawDevices();
  });
  root.addEventListener('contextmenu', event => {
    const id = event.target.closest?.('tr[data-device-row]')?.dataset.deviceRow, row = id && planController(id);
    if (!row) return;
    event.preventDefault(); popMenu(event.target.closest('td') ?? event.target, showName(show, row), controllerItems(row), { go: 'Controller' }, { x: event.clientX, y: event.clientY });
  });
  // A controller's own web page, opened in Safari from its address. A module page can't open a window itself, so it asks the
  // module to. A second press while Safari is still coming up would open it twice.
  const openableAddress = value => { const address = ipOf(String(value ?? '')).trim(); return moduleBridge?.openDevicePage && ipv4(address) ? address : ''; };
  const openWords = address => ' data-action="open-device-page" data-address="' + esc(address) + '" data-hubble-tip="' + esc('Open ' + address + ' in Safari') + '"';
  function pageLink(value, name) { const address = openableAddress(value); return address ? '<button type="button" class="hc-ip-link" data-hubble-link tabindex="-1" aria-label="' + esc('Open ' + name + ' at ' + address + ' in Safari') + '" data-hubble-key="open-page:' + esc(address) + '"' + openWords(address) + '>' + esc(address) + '</button>' : esc(value || ''); }
  function pageOpener(value, name) { const address = openableAddress(value); return address ? '<button type="button" class="hc-ip-open" data-hubble-button="quiet" data-icon-only="true" tabindex="-1" aria-label="' + esc('Open ' + name + ' at ' + address + ' in Safari') + '" data-hubble-key="open-lan:' + esc(address) + '"' + openWords(address) + '>' + icon('external-link') + '</button>' : ''; }
  root.addEventListener('mousedown', event => { if (event.target.closest?.('.hc-controller-open, .hc-ip-open')) event.preventDefault(); });
  root.addEventListener('click', event => { const button = event.target.closest?.('[data-action="open-device-page"]'); if (button) { event.stopPropagation(); openDevicePage(button.dataset.address); } });
  const pagesOpening = new Set();
  function openDevicePage(address) {
    if (!openableAddress(address) || pagesOpening.has(address)) return;
    pagesOpening.add(address);
    void moduleBridge.openDevicePage(address).catch(error => failureToast('Its web page could not be opened', { detail: error?.message })).finally(() => pagesOpening.delete(address));
  }
  function initializeDeviceWorkflow() { $('devices-work').innerHTML = '<div data-role="device-sheet-group" class="cv-devices-group hc-controller cv-sheet-fill"><div data-role="device-sheet" class="cv-sheet-fill" data-hubble-region aria-label="Devices"></div></div>'; }
  const syncDeviceControls = () => {};

  // ── A RIO dragged by its serial onto a camera or onto another RIO ──
  // Hubble's grid takes a press in its cells to select, so a press on a RIO's serial is the page's: a click still picks the
  // cell, and a drag carries the RIO.
  const dropAt = (x, y) => {
    const element = document.elementFromPoint(x, y), cell = element?.closest?.('td[data-camera][data-column="source"]'), row = element?.closest?.('tr[data-device-row]');
    if (cell) { const camera = planCamera(cell.dataset.camera), host = camera && hostOf(show, camera); return camera ? { camera: camera.id, controller: host?.kind === 'RIO' && host.serial ? host.id : '', at: cell } : null; }
    if (row && planController(row.dataset.deviceRow)?.kind === 'RIO') return { controller: row.dataset.deviceRow, at: row.querySelector('[data-drop-controller]') ?? row };
    return null;
  };
  root.addEventListener('pointerdown', event => {
    const from = event.button === 0 ? event.target.closest?.('[data-drag-controller], [data-drag-found]') : null;
    if (!from) return;
    const found = from.dataset.dragFound ? results.find(row => row.id === from.dataset.dragFound) : null, id = from.dataset.dragController ?? '', cell = from.closest('td[data-hubble-row]'), start = { x: event.clientX, y: event.clientY };
    if (!found && !id) return;
    event.stopPropagation(); event.preventDefault();
    let label = null, to = null;
    const can = target => target && !(id && target.controller === id) && (target.camera || camerasOn(show, target.controller).length > 0) ? target : null;
    const move = now => {
      now.stopPropagation();
      if (!label && Math.hypot(now.clientX - start.x, now.clientY - start.y) < 5) return;
      if (!label) { label = document.createElement('div'); label.className = 'cv-drag-label'; label.textContent = shortName(found?.serial ?? planController(id)?.serial ?? ''); document.body.append(label); }
      label.style.translate = now.clientX + 12 + 'px ' + (now.clientY + 10) + 'px';
      const next = can(dropAt(now.clientX, now.clientY));
      if (next?.at !== to?.at) { to?.at.removeAttribute('data-cv-drop'); next?.at.setAttribute('data-cv-drop', ''); }
      to = next;
    };
    const end = now => {
      for (const [type, act] of [['pointermove', move], ['pointerup', end], ['pointercancel', end], ['keydown', escape]]) window.removeEventListener(type, act, true);
      const dragged = !!label; label?.remove(); to?.at.removeAttribute('data-cv-drop');
      if (!dragged) { if (cell && now.type === 'pointerup') deviceGrid?.select({ rowId: cell.dataset.hubbleRow, columnId: cell.dataset.hubbleColumn }, undefined, { focus: true }); return; }
      if (now.type !== 'pointerup' || !to) return;
      const used = to.controller && camerasOn(show, to.controller).length, target = used ? 'r:' + to.controller : 'c:' + to.camera;
      if (found) void openAssign({ found }, target);
      else if (!camerasOn(show, id).length) void openAssign({ id }, target);
      else if (to.controller) void askSwap(id, to.controller);
      else void askTake(to.camera, id);
    };
    const escape = key => { if (key.key === 'Escape') { key.stopPropagation(); end(key); } };
    for (const [type, act] of [['pointermove', move], ['pointerup', end], ['pointercancel', end], ['keydown', escape]]) window.addEventListener(type, act, true);
  }, true);

  // ── Adding a controller, and what it is for ──
  // Discovery, a typed serial or IP, and saved controllers are in one window. Choosing one asks which camera or RCP it is
  // for, and says what it will be named and what happens to cameras that are on it already.
  const networkChoices = [['10.192.0.0/16', '10.192.0.0/16 · Cyanview'], ['10.20.0.0/16', '10.20.0.0/16 · LAN']];
  const bareSerial = text => String(text).trim().toUpperCase().replace(/\s+/g, '');
  /** What was typed, as a controller: its serial and where it answers, or only where it answers. */
  function typedController(text, kind = '') {
    const word = bareSerial(text), match = /^(?:CY-)?(?:(RIO|RCP|GATEWAY|GWY)-?)?(\d{1,3})[-.](\d{1,3})$/.exec(word);
    if (!word) return {};
    if (match && Number(match[2]) < 256 && Number(match[3]) < 256) {
      const said = match[1] ? match[1] === 'GWY' ? 'GATEWAY' : match[1] : '';
      if (said && kind && (said === 'RIO') !== (kind === 'RIO')) return { bad: 'That is ' + (said === 'RIO' ? 'a RIO' : said === 'RCP' ? 'an RCP' : 'a Gateway') + ', and this needs ' + (kind === 'RIO' ? 'a RIO' : 'an RCP') };
      return { address: '10.192.' + Number(match[2]) + '.' + Number(match[3]), numbers: match[2] + '-' + match[3], said };
    }
    return ipv4(word) ? { address: word, custom: !word.startsWith('10.192.') } : {};
  }
  const savedControllers = () => (show.savedDevices ?? []).filter(item => !show.controllers.some(row => row.serial && row.serial.toUpperCase() === String(item.serial).toUpperCase()));
  /** Every controller that was ever added is kept, so it can be found again by its serial. */
  function withSaved(plan, found) {
    const base = ipv4(baseFromSerial(found.serial) || '') ? baseFromSerial(found.serial) : '', address = String(found.hubbleIp || found.info?.address || ''), entry = { serial: found.serial, kind: found.kind, base, address: ipv4(address) ? address : base };
    if (!entry.address && !entry.base) return plan;
    const rest = (plan.savedDevices ?? []).filter(item => String(item.serial).toUpperCase() !== found.serial.toUpperCase()), here = new Set(plan.controllers.map(row => row.serial.toUpperCase()));
    while (rest.length >= 256) { const at = rest.findIndex(item => !here.has(String(item.serial).toUpperCase())); if (at < 0) return plan; rest.splice(at, 1); }
    return { ...plan, savedDevices: [...rest, entry] };
  }
  let addDialog = null;
  const closeAddController = () => { const open = addDialog; addDialog = null; open?.close(); };
  /** `target` is what the controller is for, where it was asked from: c:<camera> or r:<controller it replaces>. */
  function openAddController(camera = '', replaces = '') {
    closeAddController();
    const target = camera ? 'c:' + camera : replaces ? 'r:' + replaces : '', replaced = replaces && planController(replaces), kind = camera ? planCamera(camera)?.type === 'RCP' ? 'RCP' : 'RIO' : replaced ? replaced.kind === 'RIO' ? 'RIO' : 'RCP' : '';
    const fits = serial => !kind || (kind === 'RIO') === /^CY-RIO-/i.test(serial), body = document.createElement('div'), checks = new Map();
    body.className = 'cv-add-controller';
    body.innerHTML = '<p data-hubble-dialog-text>Discover controllers on the network, enter a serial number or IP, or select a saved controller.</p>' +
      '<div class="cv-add-row"><select data-hubble-field data-role="add-network" aria-label="Network">' + networkChoices.map(([value, label]) => '<option value="' + value + '">' + label + '</option>').join('') + '<option value="custom">Custom network…</option></select><input data-hubble-field data-role="add-custom" placeholder="10.20.101.0/24" aria-label="Custom network" hidden><select data-hubble-field data-role="add-method" aria-label="Method"><option value="ping">Fast</option><option value="broadcast">Broadcast</option></select><span class="cv-dim" data-role="add-progress" role="status"></span><span data-hubble-spacer></span><button type="button" data-hubble-button="other" data-discover>' + icon('search') + '<span>Discover</span></button></div>' +
      '<div data-role="add-found"></div><h3 class="cv-pop-title">Serial number or IP</h3><div class="cv-add-row"><input data-hubble-field data-role="add-address" placeholder="Serial or IP, like 32-19" aria-label="Serial number or IP" autocomplete="off" spellcheck="false"><button type="button" data-hubble-button="other" data-look>Add…</button></div><p class="cv-add-note" data-role="add-note" role="status"></p><div data-role="add-saved"></div>';
    const part = role => body.querySelector('[data-role="' + role + '"]'), say = (words, bad = false) => { const note = part('add-note'); setText(note, words); setAttr(note, 'data-tone', bad ? 'bad' : null); };
    const draw = (at, markup) => { if (at.paintedMarkup !== markup) { at.innerHTML = markup; at.paintedMarkup = markup; } };
    const line = (name, note, button) => '<li><b>' + esc(name) + '</b><span class="cv-dim">' + esc(note) + '</span><span data-hubble-spacer></span>' + button + '</li>';
    let searched = false;
    const paint = () => {
      const found = foundControllers().filter(row => fits(row.serial)), scanning = scanState?.state === 'scanning';
      if (scanning) searched = true;
      draw(part('add-found'), found.length ? '<h3 class="cv-pop-title">Discovered</h3><ul class="cv-add-list">' + found.map(row => line(shortName(row.serial), row.address || row.base || '', '<button type="button" data-hubble-button="other" data-add="' + esc(row.id) + '">Add…</button>')).join('') + '</ul>' : searched && !scanning ? '<p class="cv-card cv-dim">No new controllers found. Check power and network, or enter a serial number below.</p>' : '');
      setText(part('add-progress'), scanning ? scanState.method === 'broadcast' ? 'Listening on ' + scanState.range : Math.round(100 * scanState.checked / Math.max(1, scanState.total)) + '%' : '');
      const button = body.querySelector('[data-discover]'); setText(button.querySelector('span'), scanning ? 'Stop' : 'Discover');
      const saved = savedControllers().filter(item => fits(item.serial) && !found.some(row => row.serial.toUpperCase() === String(item.serial).toUpperCase()));
      draw(part('add-saved'), saved.length ? '<h3 class="cv-pop-title">Saved controllers</h3><ul class="cv-add-list">' + saved.map(item => line(shortName(item.serial), [item.address || item.base, checks.get(item.serial)].filter(Boolean).join(' · '), '<button type="button" data-hubble-button="quiet" data-forget="' + esc(item.serial) + '">Forget</button><button type="button" data-hubble-button="quiet" data-saved="' + esc(item.serial) + '">Add…</button>')).join('') + '</ul>' : '');
    };
    part('add-method').value = ui.discoveryMethod === 'broadcast' ? 'broadcast' : 'ping';
    part('add-network').addEventListener('change', () => { part('add-custom').hidden = part('add-network').value !== 'custom'; });
    part('add-address').addEventListener('input', () => { const typed = typedController(part('add-address').value, kind); say(typed.bad ?? (typed.custom ? 'Connects at ' + typed.address + ' for Hubble and REMI.' : typed.address ? 'Connects at ' + typed.address : ''), !!typed.bad); });
    const look = async (text, refused = why => say(why, true)) => {
      const typed = typedController(text, kind);
      if (!typed.address) { refused(typed.bad ?? 'Enter a serial number (32-19) or an IP'); return; }
      say('Looking for it at ' + typed.address + '…');
      const reply = await lookUp(typed);
      if (reply.why) refused(reply.why); else { closeAddController(); void openAssign(reply, target, !!target); }
    };
    body.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.dataset.add) { const found = results.find(row => row.id === button.dataset.add); if (found) { closeAddController(); void openAssign({ found }, target, !!target); } }
      else if (button.dataset.saved) { const serial = button.dataset.saved, item = savedControllers().find(row => row.serial === serial); checks.set(serial, 'checking'); paint(); void look(item?.address && item.address !== item.base ? item.address : shortSerial(serial), why => { say(''); checks.set(serial, 'offline'); paint(); void why; }); }
      else if (button.dataset.forget) { const serial = button.dataset.forget; show = { ...show, savedDevices: (show.savedDevices ?? []).filter(item => item.serial !== serial) }; rememberPage(); paint(); }
      else if ('look' in button.dataset) void look(part('add-address').value);
      else if ('discover' in button.dataset) {
        if (scanState?.state === 'scanning') { void moduleBridge.stopScan(); return; }
        const network = part('add-network').value === 'custom' ? part('add-custom').value.trim() : part('add-network').value; ui.discoveryMethod = part('add-method').value;
        void moduleBridge.scan(network, ui.discoveryMethod).catch(error => say(error?.message || 'Discovery failed', true));
      }
    });
    part('add-address').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); void look(part('add-address').value); } });
    const timer = setInterval(paint, 250), title = replaced ? replaced.serial ? 'Replace ' + shortName(replaced.serial) : 'Assign ' + controllerName(replaces) : camera ? 'Add a controller for camera ' + planCamera(camera)?.number : 'Add a controller';
    const dialog = addDialog = mountDialog({ title, body, cancelLabel: 'Done', size: 'wide', actions: () => [], onClose: () => { clearInterval(timer); if (addDialog === dialog) addDialog = null; }, onError: error => console.error(error) });
    paint(); icons(); part('add-address').focus();
  }
  // ── A controller for one camera, from its own cell ──
  // Everything that camera can be given is one press away, beside the cell that asked. The Add window is for Devices.
  let cameraController = null;
  function openCameraController(id) {
    const camera = planCamera(id), cell = root.querySelector('table[data-camera-device] td[data-camera="' + CSS.escape(id) + '"][data-column="source"]');
    if (!camera || !cell) return;
    cameraController?.popover.dispose();
    const body = document.createElement('div'), mine = cameraController = { popover: null }, rcp = camera.type === 'RCP', word = rcp ? 'RCP' : camera.type === 'RIO' ? 'RIO' : 'controller', target = 'c:' + id, fits = serial => !rcp === /^CY-RIO-/i.test(serial);
    body.className = 'cv-for-camera';
    body.innerHTML = '<div class="cv-add-row"><input data-hubble-field data-hubble-key="for-address" data-role="for-address" placeholder="Serial or IP, like 32-19" aria-label="Serial number or IP" autocomplete="off" spellcheck="false"><button type="button" data-hubble-button="quiet" data-hubble-key="for-discover" data-for="discover"><span>Discover</span></button></div><p class="cv-add-note" data-role="for-note" role="status"></p><div class="cv-for-list" data-role="for-list"></div>';
    const part = role => body.querySelector('[data-role="' + role + '"]'), say = (words, bad = false) => { setText(part('for-note'), words); setAttr(part('for-note'), 'data-tone', bad ? 'bad' : null); mine.popover?.update(); };
    const line = (value, label, note, online) => '<button type="button" class="cv-pop-item" data-hubble-own="A line of a list in Hubble’s popover, as a menu’s" data-hubble-key="for:' + esc(value) + '" data-for="' + esc(value) + '">' + (online === undefined ? '' : '<span class="cv-line-dot" data-tone="' + statusOf(online).tone + '" role="img" aria-label="' + connectionText(online) + '"></span>') + '<span>' + esc(label) + '</span><small' + (online === false ? ' class="cv-bad">' + esc([note, 'Offline'].filter(Boolean).join(' · ')) : '>' + esc(note ?? '')) + '</small></button>';
    // It is for this camera, and it is there, so the camera goes at once unless the other choice was made (asked Dec 16, 2026).
    // One with something wrong in the sheet stays, and its Sync says what.
    let asked = false, sends = true, shown = null, movedAt = -1000;
    const choice = document.createElement('div'); choice.className = 'cv-choice'; choice.setAttribute('role', 'radiogroup'); choice.setAttribute('aria-label', 'When it is assigned');
    const paintChoice = () => { choice.innerHTML = [[true, 'Assign and send'], [false, 'Assign only']].map(([value, label]) => '<button type="button" role="radio" data-hubble-own="One of two, drawn as Hubble’s segmented choice" data-hubble-key="for-send:' + value + '" data-for="' + (value ? 'send' : 'assign-only') + '" aria-checked="' + (sends === value) + '">' + label + '</button>').join(''); };
    paintChoice(); part('for-note').after(choice);
    const given = () => { if (!sends) return; const now = planCamera(id), host = now && hostOf(show, now); if (host?.serial && device(host.id)?.online !== false && !syncText(show, now, planLive, sendState).problem) void startSend({ cameras: [id] }); };
    const paint = () => {
      const now = planCamera(id); if (!now) { mine.popover.close(); return; }
      const groups = new Map(), put = (group, markup) => groups.set(group, (groups.get(group) ?? '') + markup), found = foundControllers().filter(row => fits(row.serial));
      for (const row of found) put('Found on the network', line('found:' + row.id, shortName(row.serial), row.address || row.base || '', true));
      // Taking another camera's RIO, or trading with it, is in the cell's own list. Here it would only be in the way.
      for (const row of planControllerChoices(show, now)) if (/^(assign|share):/.test(row.value)) { const [label, ...note] = row.label.split(' · '); put(row.group, line(row.value, label, note.join(' · '), row.controller ? device(row.controller)?.online ?? null : undefined)); }
      for (const item of savedControllers()) if (fits(item.serial) && !found.some(row => row.serial.toUpperCase() === String(item.serial).toUpperCase())) put('Used before', line('saved:' + item.serial, shortName(item.serial), '', null));
      const scanning = scanState?.state === 'scanning', markup = [...groups].map(([name, rows]) => '<h3 class="cv-pop-title">' + esc(name) + '</h3>' + rows).join('') || '<p class="cv-dim">' + (asked && !scanning ? 'No ' + word + ' found. Check its power and network, or type its serial.' : 'Press Discover to look for ' + (word === 'RIO' ? 'a RIO' : word === 'RCP' ? 'an RCP' : 'a controller') + ', or type its serial.') + '</p>';
      if (scanning) asked = true;
      setText(body.querySelector('[data-for="discover"] span'), !scanning ? 'Discover' : scanState.method === 'broadcast' ? 'Stop' : 'Stop · ' + Math.round(100 * scanState.checked / Math.max(1, scanState.total)) + '%');
      // A line that moved as it was pressed would give the camera another controller, and send it.
      const lines = [...markup.matchAll(/data-for="([^"]*)"/g)].map(found => found[1]).join(' '); if (lines !== shown) { if (shown !== null) movedAt = performance.now(); shown = lines; }
      if (part('for-list').paintedMarkup !== markup) { part('for-list').innerHTML = markup; part('for-list').paintedMarkup = markup; mine.popover?.update(); }
    };
    const look = async text => {
      const named = controllerTyped(planCamera(id), text);
      if (named?.startsWith('assign:') && hostOf(show, planCamera(id))?.id !== named.slice(7)) { mine.popover.close(); editCameraRoutes([{ rowId: id, columnId: 'source', value: named }]); given(); return; }
      const typed = typedController(text, rcp ? 'RCP' : 'RIO');
      if (!typed.address) { say(typed.bad ?? 'Enter a serial such as 32-19, or an IP', true); return; }
      say('Looking for it at ' + typed.address + '…');
      const reply = await lookUp(typed);
      if (cameraController !== mine) return;
      if (reply.why) say(reply.why, true); else { mine.popover.close(); void openAssign(reply, target, true, given); }
    };
    body.addEventListener('click', event => {
      const what = event.target.closest('[data-for]')?.dataset.for;
      if (!what || part('for-list').contains(event.target) && performance.now() - movedAt < 500) return;
      if (what === 'send' || what === 'assign-only') { sends = what === 'send'; paintChoice(); choice.querySelector('[aria-checked="true"]').focus(); return; }
      if (what === 'discover') {
        if (scanState?.state === 'scanning') { void moduleBridge.stopScan(); return; }
        asked = true; say(''); void moduleBridge.scan('10.192.0.0/16', ui.discoveryMethod === 'broadcast' ? 'broadcast' : 'ping').catch(error => say(error?.message || 'Discovery failed', true));
      } else if (what.startsWith('saved:')) { const serial = what.slice(6), item = savedControllers().find(row => row.serial === serial); void look(item?.address && item.address !== item.base ? item.address : shortSerial(serial)); }
      else if (what.startsWith('found:')) { const found = results.find(row => row.id === what.slice(6)); mine.popover.close(); if (found) void openAssign({ found }, target, true, given); }
      else { mine.popover.close(); editCameraRoutes([{ rowId: id, columnId: 'source', value: what }]); given(); }
    });
    part('for-address').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); void look(part('for-address').value); } });
    const timer = setInterval(paint, 250);
    mine.popover = mountPopover({ anchor: cell, body, label: 'A ' + word + ' for camera ' + camera.number, width: 340, onClose: () => { clearInterval(timer); setTimeout(() => { if (cameraController === mine) cameraController = null; mine.popover.dispose(); }, 0); }, onError: error => console.error('Cyanview:', error) });
    paint(); mine.popover.open(); part('for-address').focus({ preventScroll: true });
  }
  /** Looks where a typed serial or IP would answer. Nothing is written to what answers. */
  async function lookUp(typed) {
    const known = show.controllers.find(row => row.serial && (hubbleAddress(row) === typed.address || typed.numbers && shortSerial(row.serial) === typed.numbers));
    if (known) {
      if (known.spare || known.kind === 'RIO' && !camerasOn(show, known.id).length) return { id: known.id };
      return { why: shortName(known.serial) + ' is already assigned to ' + (known.kind === 'RIO' ? 'camera ' + listWords(camerasOn(show, known.id).map(camera => camera.number)) : showName(show, known)) };
    }
    try { const { found, existing } = await moduleBridge.probe(typed.address); return { made: { ...found, ...(typed.custom && typed.address !== baseFromSerial(found.serial) ? { hubbleIp: typed.address } : {}) }, existing }; }
    catch (error) { return { why: /in Devices/.test(error?.message ?? '') ? error.message : 'No controller answered at ' + typed.address }; }
  }
  /** A serial or IP typed straight into a camera's Controller cell. */
  async function lookUpController(text, camera) {
    const typed = typedController(text, planCamera(camera)?.type === 'RCP' ? 'RCP' : 'RIO'), reply = typed.address ? await lookUp(typed) : { why: typed.bad ?? 'Enter a serial such as 32-19, or an IP' };
    if (reply.why) { refuseCameraCell(camera, 'source', text, reply.why); renderCameras(); } else void openAssign(reply, 'c:' + camera, true);
  }
  async function addFoundController(found, { camera = '' } = {}) { await openAssign({ found }, camera ? 'c:' + camera : '', !!camera); }

  // ── Assign: which camera or RCP a controller is for ──
  const camerasWord = cameras_ => (cameras_.length > 1 ? 'cameras ' : 'camera ') + listWords(cameras_.map(camera => camera.number)), capital = text => text[0].toUpperCase() + text.slice(1);
  /**
   * `what` is a controller that was discovered (found), one that was looked up (made) or one in Devices (id). With `quick`
   * it goes straight to `target`, which was said by where it was asked from: only cameras left on it are asked about.
   */
  async function openAssign(what, target = '', quick = false, done = () => {}) {
    let made = what.made, existing = what.existing ?? [];
    const own = what.id ? planController(what.id) : null;
    if (own) { existing = observed.existing?.[own.id] ?? []; made = { id: own.id, kind: own.kind, serial: own.serial }; }
    else if (!made) { try { const reply = await moduleBridge.importDevice(what.found); made = reply.found; existing = reply.existing; } catch (error) { failureToast(shortName(what.found.serial) + ' could not be added', { detail: error?.message }); return; } }
    if (!own) void restoreCameraChoiceCatalogs();
    const rio = made.kind === 'RIO', left = existing.filter(row => !row.copy), copies = existing.length - left.length, count = existing.length, it = count === 1 ? 'it' : 'them', called = shortName(made.serial);
    const usable = camera => !!camera && hostOf(show, camera)?.id !== made.id, option = (value, name, note, side = '') => ({ value, name, note, side }), groups = [];
    if (rio) {
      const none = show.cameras.filter(camera => !hostOf(show, camera)?.serial && !camera.shareWith && (camera.type === 'RIO' || camera.type === '')), rios = show.controllers.filter(row => row.kind === 'RIO' && row.id !== made.id && camerasOn(show, row.id).length), others = show.cameras.filter(camera => usable(camera) && hostOf(show, camera)?.serial && hostOf(show, camera).kind !== 'RIO');
      groups.push(['Unassigned cameras', none.map(camera => option('c:' + camera.id, 'Camera ' + camera.number, camera.name, lanText(show, camera.type === 'RIO' ? camera : { ...camera, type: 'RIO' }).text))],
        ['Replace an existing RIO', rios.map(row => option('r:' + row.id, capital(camerasWord(camerasOn(show, row.id))), 'currently ' + shortName(row.serial), onlineText(row.id).toLowerCase()))],
        ['Move from another controller', others.map(camera => option('c:' + camera.id, 'Camera ' + camera.number, camera.name, 'currently on ' + (hostOf(show, camera).id === show.master.id ? 'Master' : showName(show, hostOf(show, camera)))))],
        ['Other', [option('spare', 'Spare', 'Add without assigning a camera')]]);
    } else {
      const rcps = show.controllers.filter(row => row.kind === made.kind && !row.spare && row.id !== made.id), planned = show.controllers.filter(row => row.kind !== 'RIO' && !row.spare && !row.serial), here = rcps.filter(row => row.serial), master = planController(show.master.id);
      const next = useSpare(addedWith(show, made, own, false), made.id), as = showName(next, next.controllers.find(row => row.id === made.id));
      groups.push(['Unassigned', planned.map(row => { const on = camerasOn(show, row.id); return option('r:' + row.id, showName(show, row), on.length ? capital(camerasWord(on)) : 'REMI only', lanOf(show, row).split('/')[0]); })], ['New', [option('new', as, 'Added to REMI')]],
        [made.kind === 'Gateway' ? 'Replace the Master' : 'Replace an existing RCP', (made.kind === 'Gateway' && master?.serial && master.id !== made.id ? [master] : here).map(row => option('r:' + row.id, showName(show, row), 'currently ' + shortSerial(row.serial), onlineText(row.id).toLowerCase()))],
        ['Other', [option('spare', 'Spare', 'Add without assigning ' + (made.kind === 'Gateway' ? 'a role' : 'an RCP'))]]);
    }
    const all = groups.flatMap(([, rows]) => rows), word = rio ? 'camera' : 'RCP';
    let chosen = target, clear = true;
    // One that isn't in the list, a camera on another RIO, is asked for by its own name.
    if (target && !all.some(row => row.value === target)) { const camera = target.startsWith('c:') && planCamera(target.slice(2)); if (camera && (hostOf(show, camera)?.kind ?? made.kind) !== undefined) groups.unshift(['Selected', [option(target, 'Camera ' + camera.number, camera.name, hostOf(show, camera)?.serial ? 'currently ' + spokenName(show, hostOf(show, camera)) : '')]]); else chosen = ''; }
    const work = plan => {
      const next = addedWith(plan, made, own, count > 0 && clear), [kind, id] = [chosen.split(':')[0], chosen.slice(chosen.indexOf(':') + 1)];
      return kind === 'c' ? assignCamera(next, id, made.id) : kind === 'r' ? replaceController(next, id, made.id) : kind === 'new' ? useSpare(next, made.id) : next;
    };
    const who = () => { const [kind, id] = [chosen.split(':')[0], chosen.slice(chosen.indexOf(':') + 1)]; if (!chosen) return ''; if (kind === 'spare') return 'spare'; if (kind === 'new') return all.find(row => row.value === 'new').name; if (kind === 'c') return 'camera ' + planCamera(id)?.number; const row = planController(id); return row.kind === 'RIO' ? camerasWord(camerasOn(show, id)) : showName(show, row); };
    const commit = () => {
      const on = who(), replaced = chosen.startsWith('r:') && planController(chosen.slice(2)), after = editPlan(chosen === 'spare' ? called + ' added as a spare' : replaced?.serial && replaced.kind === 'RIO' ? shortName(replaced.serial) + ' replaced by ' + called + ' on ' + on : called + ' assigned ' + (rio ? 'to ' + on : 'as ' + on), work, { undo: true });
      return after;
    };
    if (quick && target) {
      chosen = target;
      if (count) {
        const named = [...left.slice(0, 4).map(row => row.number + ' · ' + row.name), left.length > 4 ? (left.length - 4) + ' more' : '', copies ? countOf(copies, 'REMI copy').replace('copys', 'copies') : ''].filter(Boolean).join(', ');
        const answer = await askChoice({ title: 'Assign ' + called + (rio ? ' to ' : ' as ') + who() + '?', message: 'It still has ' + named + ' from before.', actions: [{ id: 'keep', label: 'Keep ' + it + ' and assign', kind: 'quiet' }, { id: 'clear', label: 'Clear and assign', kind: 'danger' }] });
        if (!answer) return;
        clear = answer === 'clear';
      }
      // It says why where it couldn't be done.
      if (!commit()) done(); return;
    }
    const body = document.createElement('div');
    body.className = 'cv-assign';
    const summary = () => {
      if (!chosen || chosen === 'spare') return '';
      let after; try { after = work(show); } catch (error) { return '<p class="cv-card cv-bad">' + esc(error.message) + '</p>'; }
      const row = after.controllers.find(item => item.id === made.id), lan = ipOf(lanOf(after, row)), old = chosen.startsWith('r:') ? planController(chosen.slice(2)) : null, off = old?.serial && device(old.id)?.online === false, oldLan = old ? ipOf(lanOf(show, old)) : '', on = old ? camerasOn(show, old.id) : [];
      const remi = old?.id === show.master.id ? show.cameras.filter(camera => camera.master && hostOf(show, camera)?.serial && hostOf(show, camera).id !== old.id) : [], others = show.controllers.filter(item => item.kind !== 'RIO' && item.serial && !item.spare && item.id !== old?.id);
      return '<div class="cv-card">Name: <b>' + esc(showName(after, row)) + '</b>' + (lan ? ' · LAN IP: <b>' + esc(lan) + '</b>' : '') + (made.hubbleIp ? ' · Connection IP: <b>' + esc(made.hubbleIp) + '</b>' : '') +
        (old?.serial ? '<div class="cv-warn">' + esc(shortName(old.serial)) + (off ? ' is offline' + (oldLan ? ' and still holds ' + esc(oldLan) + '. Do not power on both controllers until Hubble has cleared it.' : '.') : (oldLan ? ' releases ' + esc(oldLan) + ' and' : '') + ' becomes a spare.') + '</div>' : '') + '<div class="cv-dim">Changes are applied on Send all.</div></div>' +
        (old?.id === show.master.id && old.serial ? '<p class="cv-card">Moves to the new controller: ' + (on.length ? esc(capital(camerasWord(on))) : '') + (on.length && remi.length ? ', and ' : '') + (remi.length ? 'REMI for ' + esc(camerasWord(remi)) : on.length ? '' : 'no cameras') + '. ' + (others.length ? esc(listWords(others.map(item => showName(show, item)))) + ' will reconnect. ' : '') + 'Camera control on the RCPs is interrupted during the change.</p>' : '');
    };
    const paint = () => {
      const top = body.scrollTop;
      body.innerHTML = '<p data-hubble-dialog-text>' + (rio ? 'Select the camera for this RIO.' : 'Select the ' + (made.kind === 'Gateway' ? 'role' : 'RCP') + ' for this controller.') + ' Camera numbers, names and IPs do not change.</p>' +
        (count ? '<div class="cv-card"><b>Existing ' + (count === 1 ? 'camera' : 'cameras') + ': ' + esc([...left.slice(0, 6).map(row => row.number + ' · ' + row.name), left.length > 6 ? (left.length - 6) + ' more' : '', copies ? countOf(copies, 'REMI copy').replace('copys', 'copies') : ''].filter(Boolean).join(', ')) + '.</b> Left from a previous configuration. Confirm this is the correct controller.<div class="cv-choice" role="radiogroup" aria-label="Existing cameras"><button type="button" role="radio" data-hubble-own="One of a few, drawn as Hubble’s segmented choice" data-clear="1" aria-checked="' + clear + '">Clear ' + it + '</button><button type="button" role="radio" data-hubble-own="One of a few, drawn as Hubble’s segmented choice" data-clear="" aria-checked="' + !clear + '">Keep ' + it + '</button></div></div>' : '') +
        groups.filter(([, rows]) => rows.length).map(([title, rows]) => '<fieldset><legend class="cv-pop-title">' + title + '</legend>' + rows.map(row => '<label class="cv-option"><input type="radio" data-hubble-radio data-hubble-key="assign-' + esc(row.value) + '" name="cv-assign" value="' + esc(row.value) + '"' + (row.value === chosen ? ' checked' : '') + '><b>' + esc(row.name) + '</b><span>' + esc(row.note) + '</span><span>' + esc(row.side) + '</span></label>').join('') + '</fieldset>').join('') + '<div data-role="assign-summary">' + summary() + '</div>';
      body.scrollTop = top;
    };
    const label = () => { const on = who(), clears = count > 0 && clear; return !on ? 'Select ' + (rio ? 'a camera' : 'an RCP') : chosen === 'spare' ? (clears ? 'Clear and add as spare' : 'Add as spare') : (clears ? 'Clear and assign ' : 'Assign ') + (rio ? 'to ' : 'as ') + on; };
    const dialog = mountDialog({ title: 'Assign ' + called, body, size: 'wide', actions: () => [{ id: 'assign', label: label(), kind: count && clear && chosen ? 'danger' : 'main', ...(chosen ? {} : { disabledReason: 'Select a ' + word + ' first' }), onPress: () => { commit(); return true; } }], onError: error => console.error('Cyanview:', error) });
    body.addEventListener('change', event => { if (event.target.name !== 'cv-assign') return; chosen = event.target.value; body.querySelector('[data-role="assign-summary"]').innerHTML = summary(); dialog.update(); });
    body.addEventListener('click', event => { const button = event.target.closest('[data-clear]'); if (!button) return; clear = button.dataset.clear === '1'; for (const item of body.querySelectorAll('[data-clear]')) item.setAttribute('aria-checked', String((item.dataset.clear === '1') === clear)); dialog.update(); });
    paint(); icons(); dialog.update();
    body.querySelector('input:checked, input')?.focus();
  }
  function addedWith(plan, made, own, clear) {
    if (own) return clear ? { ...plan, controllers: plan.controllers.map(row => row.id === own.id ? { ...row, clearFirst: true } : row) } : plan;
    return withSaved(addController(plan, made, { clear }), made);
  }

  // ── Swapping, replacing and reassigning ──
  async function askSwap(a, b) {
    const one = planController(a), two = planController(b), off = [one, two].filter(row => device(row.id)?.online === false), body = document.createElement('div');
    const line = (row, other) => '<tr><th scope="row">' + esc(capital(camerasWord(camerasOn(show, row.id)))) + '</th><td>' + esc(shortName(row.serial)) + '</td><td><b>' + esc(shortName(other.serial)) + '</b><small>' + esc([showName(show, row), ipOf(lanOf(show, row))].filter(Boolean).join(' · ')) + '</small></td></tr>';
    body.innerHTML = '<p data-hubble-dialog-text>Camera numbers, names and IPs do not change.</p><table class="cv-swap" data-hubble-table aria-label="What each camera moves to"><thead><tr><th>Camera</th><th>Current controller</th><th>New controller</th></tr></thead><tbody>' + line(one, two) + line(two, one) + '</tbody></table>' +
      (off.length ? '<p class="cv-card cv-warn">' + esc(listWords(off.map(row => shortName(row.serial)))) + (off.length === 1 ? ' is' : ' are') + ' offline. The swap starts when both controllers are online. No changes are made before then.</p>' : '') + '<ol class="cv-order"><li>Release both LAN IPs</li><li>Configure each camera on its new controller</li><li>Update REMI on the Master, then the RCPs</li></ol>';
    if (await askChoice({ title: 'Swap ' + shortName(one.serial) + ' and ' + shortName(two.serial) + '?', body, size: 'wide', actions: [{ id: 'swap', label: 'Swap', kind: 'main' }] }) !== 'swap') return;
    if (editPlan(shortName(one.serial) + ' and ' + shortName(two.serial) + ' swapped', plan => swapControllers(plan, a, b)) === '') toastWithUndo(shortName(one.serial) + ' and ' + shortName(two.serial) + (off.length ? ' will swap when ' + listWords(off.map(row => shortName(row.serial))) + (off.length === 1 ? ' is online.' : ' are online.') : ' swapped. Changes are applied on Send all.'));
  }
  async function askTake(camera, id) {
    const row = planController(id), on = camerasOn(show, id).filter(item => item.id !== camera), at = planCamera(camera);
    if (on.length && !await askFirst({ title: 'Reassign ' + shortName(row.serial) + ' to camera ' + at.number + '?', message: capital(camerasWord(on)) + ' will have no RIO assigned.', confirmLabel: 'Reassign' })) return;
    editPlan(shortName(row.serial) + ' reassigned to camera ' + at.number + (on.length ? '. ' + capital(camerasWord(on)) + ' unassigned' : ''), plan => takeController(plan, camera, id), { undo: true });
  }
  function openReplaceMenu(button, id) {
    const row = planController(id), same = kind => (row.kind === 'RIO') === (kind === 'RIO'), items = [];
    for (const found of foundControllers().filter(item => same(/^CY-RIO-/i.test(item.serial) ? 'RIO' : 'RCP'))) items.push({ id: 'found:' + found.id, label: shortName(found.serial), note: 'found', status: statusOf(true), group: 'with', run: () => void openAssign({ found }, 'r:' + id) });
    for (const other of show.controllers.filter(item => item.id !== id && item.serial && same(item.kind) && !camerasOn(show, item.id).length && (item.kind === 'RIO' || item.spare))) items.push({ id: 'spare:' + other.id, label: shortName(other.serial), note: 'spare', status: statusOf(device(other.id)?.online ?? null), group: 'with', run: () => void openAssign({ id: other.id }, 'r:' + id) });
    items.push({ id: 'discover', label: 'Discover controllers…', group: 'more', run: () => openAddController('', id) });
    popMenu(button, 'Replace ' + shortName(row.serial) + ' with', items, { with: 'Replace ' + shortName(row.serial) + ' with' });
  }
  function openSwapMenu(button, id) {
    const row = planController(id), others = show.controllers.filter(item => item.kind === 'RIO' && item.id !== id && camerasOn(show, item.id).length);
    popMenu(button, 'Swap', others.map(item => ({ id: item.id, label: shortName(item.serial), note: camerasWord(camerasOn(show, item.id)), status: statusOf(device(item.id)?.online ?? null), group: 'with', run: () => void askSwap(id, item.id) })), { with: 'Swap ' + shortName(row.serial) + ' with' });
  }
  /** Adds everything that was found. Cameras that are on them already are kept, and are listed on each. */
  async function addEveryFound(button) {
    setButtonBusy(button, true);
    const added = [];
    for (const candidate of foundControllers().filter(row => !ignoredControllers.has(row.serial))) { try { added.push((await moduleBridge.importDevice(candidate)).found); } catch (error) { failureToast(candidate.serial + ' could not be added', { detail: error?.message }); } }
    await restoreCameraChoiceCatalogs();
    if (added.length) editPlan(countOf(added.length, 'controller') + ' added as ' + (added.length === 1 ? 'a spare' : 'spares'), plan => added.reduce((next, found) => next.controllers.some(row => row.serial.toUpperCase() === found.serial.toUpperCase()) ? next : withSaved(addController(next, found), found), plan), { undo: true });
    else setButtonBusy(button, false);
  }
  const staysUnassigned = on => on.length ? capital(camerasWord(on)) + (on.length === 1 ? ' remains' : ' remain') + ' on the sheet, unassigned. ' : '';
  async function askClearController(id) {
    const row = planController(id), name = row.serial ? shortName(row.serial) : showName(show, row);
    if (await askFirst({ title: 'Clear ' + name + '?', message: 'All cameras, REMI connections and LAN IPs are removed from the controller. ' + staysUnassigned(camerasOn(show, id)), confirmLabel: 'Clear ' + name, danger: true })) editPlan(name + ' will be cleared on Send all', plan => clearController(plan, id), { undo: true });
  }
  async function askClearControllers(rows) {
    const on = rows.flatMap(row => camerasOn(show, row.id));
    if (await askFirst({ title: 'Clear ' + (rows.length === 1 ? shortName(rows[0].serial) : 'all ' + rows.length + ' RCPs and Gateways') + '?', message: listWords(rows.map(row => showName(show, row) + ' ' + shortSerial(row.serial))) + '. All cameras, REMI connections and LAN IPs are removed from ' + (rows.length === 1 ? 'it' : 'them') + '. ' + staysUnassigned(on), confirmLabel: 'Clear ' + (rows.length === 1 ? shortName(rows[0].serial) : rows.length + ' controllers'), danger: true })) editPlan((rows.length === 1 ? shortName(rows[0].serial) : rows.length + ' controllers') + ' will be cleared on Send all', plan => rows.reduce((next, row) => clearController(next, row.id), plan), { undo: true });
  }
  // What is taken out of Hubble keeps what is on it. Its camera and LAN IP then clash with whatever takes its place, so one that
  // can be cleared first is (Dec 16, 2026). It leaves Devices once the controller has confirmed that.
  const removeOnceClear = new Set();
  function takeOutController(id, name) {
    if (sidePanelOn === id) closeSidePanel();
    const row = planController(id);
    editPlan(name + ' removed', plan => { const next = removeController(plan, id); return row.serial ? next : { ...next, controllers: next.controllers.filter(item => item.id !== id) }; }, { undo: true });
  }
  function clearedToRemove(next) {
    for (const id of [...removeOnceClear]) {
      const row = planController(id);
      if (!row || next.failed[id]) { removeOnceClear.delete(id); continue; }
      if (row.clearFirst || row.confirmed?.lans.length) continue;
      removeOnceClear.delete(id); setTimeout(() => { if (planController(id)) takeOutController(id, shortName(row.serial)); }, 0);
    }
  }
  async function askRemoveController(id) {
    const row = planController(id), name = row.serial ? shortName(row.serial) : showName(show, row);
    if (!row.serial) { takeOutController(id, name); return; }
    const own = show.cameras.filter(camera => camera.confirmed?.controller === id), there = (observed.existing?.[id] ?? []).filter(camera => !camera.copy), lans = (row.confirmed?.lans ?? []).map(lan => ipOf(lan.address)), left = [...own.map(camera => camera.number + ' · ' + camera.name), ...there.map(camera => camera.number + ' · ' + camera.name)];
    const has = [...left.slice(0, 4), ...(left.length > 4 ? [(left.length - 4) + ' more'] : []), ...lans], off = device(id)?.online !== true, stays = staysUnassigned(camerasOn(show, id));
    if (!has.length) { if (await askFirst({ title: 'Remove ' + name + ' from Hubble?', message: stays, confirmLabel: 'Remove', danger: true })) takeOutController(id, name); return; }
    const answer = await askChoice({ title: 'Remove ' + name + ' from Hubble?', message: stays + name + ' has ' + listWords(has) + (off ? '. It is offline, so it can’t be cleared now, and can clash with the controller that takes over.' : '. Left on it, that can clash with the controller that takes over.'),
      actions: [{ id: 'keep', label: 'Remove only', kind: 'quiet' }, ...(off ? [] : [{ id: 'clear', label: 'Clear and remove', kind: 'danger' }])] });
    if (answer === 'keep') takeOutController(id, name);
    else if (answer === 'clear' && !editPlan(name + ' will be cleared and removed', plan => clearController(plan, id))) { removeOnceClear.add(id); void startSend({ cameras: [], controllers: [id] }); }
  }
  const deleteExisting = (plan, id, rows) => ({ ...plan, removals: [...plan.removals, ...rows.map(camera => ({ controller: id, key: camera.key, number: camera.number, name: camera.name, copies: {} }))] });
  async function askDeleteExisting(rows) {
    const total = rows.reduce((sum, row) => sum + observed.existing[row.id].length, 0);
    if (await askFirst({ title: 'Delete ' + countOf(total, 'camera') + ' that ' + (total === 1 ? 'is' : 'are') + ' not on the sheet?', message: rows.map(row => spokenName(show, row) + ': ' + observed.existing[row.id].map(camera => camera.number + ' · ' + camera.name).slice(0, 6).join(', ')).join('. ') + '. They are deleted on Send all.', confirmLabel: 'Delete ' + countOf(total, 'camera'), danger: true })) editPlan(countOf(total, 'camera') + ' will be deleted on Send all', plan => rows.reduce((next, row) => deleteExisting(next, row.id, observed.existing[row.id]), plan), { undo: true });
  }
  /** A controller's right-click menu. */
  function controllerItems(row) {
    const on = camerasOn(show, row.id), items = [{ id: 'settings', label: 'Settings…', group: 'go', run: () => openControllerPanel(row.id) }, { id: 'open', label: 'Open web page', group: 'go', run: () => openDevicePage(hubbleAddress(row)) }];
    if (row.kind === 'RIO' && !on.length || row.spare) items.push({ id: 'assign', label: row.kind === 'RIO' ? 'Assign a camera…' : 'Assign…', group: 'use', run: () => void openAssign({ id: row.id }) });
    else if (row.kind !== 'RIO' && row.id !== show.master.id) items.push({ id: 'master', label: 'Set as Master…', group: 'use', run: () => void askMaster(row.id) });
    const clash = lanClashOf(row.id);
    if (clash) { const free = lanToFree(clash); items.push({ id: 'free-lan', label: 'Remove ' + clash.address + ' from ' + shortName(free.serial) + '…', group: 'clear', danger: true, run: () => void freeAddress(free) }); }
    items.push({ id: 'clear', label: 'Clear controller…', group: 'clear', danger: true, run: () => void askClearController(row.id) }, { id: 'remove', label: 'Remove from Hubble…', group: 'clear', danger: true, run: () => void askRemoveController(row.id) });
    return items;
  }
  root.addEventListener('click', event => {
    const button = event.target.closest?.('button[data-action]');
    if (!button || button.disabled) return;
    const id = button.dataset.deviceId;
    switch (button.dataset.action) {
      case 'add-controller': openAddController(); break;
      case 'camera-controller': { const id = button.dataset.cameraId; if (planCamera(id)?.type === 'Master') openMasterMenu(button); else openCameraController(id); break; }
      case 'controller-settings': if (sidePanelOn === id) closeSidePanel(); else openControllerPanel(id); break;
      case 'assign-camera': void openAssign({ id }); break;
      case 'add-found': { const found = results.find(row => row.id === button.dataset.foundId); if (found) void openAssign({ found }, onlyWanting(found)); break; }
      case 'add-all-found': void addEveryFound(button); break;
      case 'ignore-found': ignoredControllers.add(button.dataset.serial); renderDeviceSheet(); syncSummary(); remember(); toast(shortName(button.dataset.serial) + ' ignored. Discover again to show it.', { undo: () => { ignoredControllers.delete(button.dataset.serial); renderDeviceSheet(); syncSummary(); remember(); } }); break;
      case 'unassigned-only': unassignedOnly = !unassignedOnly; renderCameras(); break;
    }
  });
  /** With one camera waiting for a RIO, a RIO that was found is offered for it. */
  function onlyWanting(found) { const none = needsController(show).filter(camera => camera.type === 'RIO' && !camera.shareWith); return /^CY-RIO-/i.test(found.serial) && none.length === 1 ? 'c:' + none[0].id : ''; }

  // ── The side panel: a controller's own settings, and History ──
  // What is used rarely and does not belong in a column: its cameras, more LAN IPs, WAN, custom connection IPs, and
  // replacing, swapping, clearing and removing it. It stands beside the sheets, which keep the room it leaves.
  let sidePanel = null, sidePanelOn = '', customOpen = false, customNote = null, customDraft = null;
  const sideBody = document.createElement('div');
  sideBody.className = 'cv-side';
  // The switch is Hubble's, made once and put back into each drawing.
  const customSlot = document.createElement('span'), customOn = () => { const row = planController(sidePanelOn); return !!(row?.hubbleIp || row?.remiIp) || customOpen; };
  customSlot.className = 'cv-bare';
  let customSwitch = null;
  void hubbleSwitch({ root: customSlot, label: 'Custom connection IPs', layout: 'inline', getState: () => ({ checked: customOn() }), onCheckedChange: () => void sideDo('custom') }).then(mounted => { customSwitch = mounted; });
  const sideTitle = () => sidePanelOn === 'history' ? 'History' : planController(sidePanelOn) ? (planController(sidePanelOn).spare || planController(sidePanelOn).kind === 'RIO' && !camerasOn(show, sidePanelOn).length ? 'Spare' : showName(show, planController(sidePanelOn))) + ' · ' + shortName(planController(sidePanelOn).serial) : 'Controller';
  function openSide(on) {
    if (sidePanelOn !== on) { customOpen = false; customNote = null; customDraft = null; sideWan = ''; sideBody.paintedMarkup = null; }
    sidePanelOn = on;
    if (tab !== 'setup') setTab('setup');
    paintSidePanel();
    sidePanel ??= mountSidePanel({ root: root.querySelector('[data-pending-host="setup"]'), title: sideTitle, body: sideBody, width: 340, dock: true, onOpenChange: open => { if (!open) { sidePanelOn = ''; paintHistoryButton(); } }, onError: error => console.error('Cyanview:', error) });
    sidePanel.update(); sidePanel.open(); icons(); paintHistoryButton();
  }
  const openControllerPanel = id => { if (planController(id)) openSide(id); };
  const openHistory = () => { if (sidePanelOn === 'history') closeSidePanel(); else openSide('history'); };
  function closeSidePanel() { if (!sidePanelOn) return; sidePanelOn = ''; sidePanel?.close(); paintHistoryButton(); }
  function paintHistoryButton() { setAttr(root.querySelector('[data-hubble-key="history"]'), 'aria-pressed', String(sidePanelOn === 'history')); root.querySelector('[data-pending-host="setup"]')?.toggleAttribute('data-cv-side-open', !!sidePanelOn); }
  const historyDay = at => { const date = new Date(at), today = new Date(), day = new Date(today - 864e5), same = other => date.toDateString() === other.toDateString(); return same(today) ? '' : same(day) ? 'Yesterday' : date.toLocaleDateString(undefined, { month: 'long', day: 'numeric' }); };
  const historyTime = at => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
  function historyMarkup() {
    let day = '';
    const rows = show.history.map(row => { const on = historyDay(row.at), head = on !== day ? '<h3>' + esc(on || 'Today') + '</h3>' : ''; day = on; return head + '<time datetime="' + esc(row.at) + '">' + esc(historyTime(row.at)) + '</time><span>' + esc(row.text) + '<small' + (row.by === 'person' ? '' : ' class="cv-warn"') + '>' + esc(row.by === 'person' ? 'You' : row.by) + '</small></span>'; }).join('');
    return '<p class="cv-dim">Changes made in Hubble and on the controllers.</p>' + (rows ? '<div class="cv-history">' + rows + '</div>' : '<p class="cv-dim">Nothing yet.</p>');
  }
  // What a controller did by itself: gone or back, or something changed on it outside Hubble. Each is told once, by the
  // minute, so two windows that see the same thing write one line.
  function noteController(id, text) {
    const row = planController(id), by = row ? shortName(row.serial) : 'A controller', at = new Date().toISOString().slice(0, 16) + ':00.000Z';
    if (!planLoaded || show.history.slice(0, 40).some(item => item.text === text && item.at === at)) return;
    show = remembered(show, text, by, at); rememberPage(); if (sidePanelOn === 'history') paintSidePanel();
  }
  const heardStart = new Map(), heardOnline = new Map(), heardCameras = new Map();
  function noteChanges() {
    for (const d of devices) { const at = systemOf(d.id)?.startedAt, before = heardStart.get(d.id); if (at) { heardStart.set(d.id, at); if (before && at - before > 90000) noteController(d.id, shortName(d.serial) + ' restarted'); } }
    for (const d of devices) { const was = heardOnline.get(d.id); if (d.online === null || d.online === undefined) continue; heardOnline.set(d.id, d.online); if (was !== undefined && was !== d.online) noteController(d.id, shortName(d.serial) + (d.online ? ' is back online' : ' went offline')); }
  }
  function noteObserved(next, first) {
    const said = row => row.kind === 'differs' ? Object.entries(row.values ?? {}).map(([field, value]) => settingWord(field) + (field === 'password' ? ' changed' : ' changed to ' + value)).join(', ') : row.kind;
    for (const [id, row] of Object.entries(next.cameras ?? {})) {
      const text = said(row), was = heardCameras.get(id); heardCameras.set(id, text);
      const camera = planCamera(id), at = planController(row.controller);
      if (first || was === text || !camera || !at) continue;
      noteController(row.controller, 'Camera ' + camera.number + (row.kind === 'differs' ? ' ' + text : row.kind === 'missing' ? ' deleted from ' + spokenName(show, at) : ' not connected to Master'));
    }
    for (const id of [...heardCameras.keys()]) if (!next.cameras?.[id]) heardCameras.delete(id);
  }
  const wanOf = row => row.wan ?? row.confirmed?.wan;
  function controllerMarkup(row) {
    const on = camerasOn(show, row.id), there = row.clearFirst ? [] : observed.existing?.[row.id] ?? [], lan = ipOf(lanOf(show, row)), wan = wanOf(row), mode = !wan ? '' : wan.dhcp ? 'dhcp' : wan.address ? 'static' : 'off', custom = !!(row.hubbleIp || row.remiIp) || customOpen, automatic = baseFromSerial(row.serial) || '';
    const field = (name, label, value, placeholder = '', extra = '') => '<label>' + label + '<span><input data-hubble-field data-hubble-key="side:' + name + '" data-side-field="' + name + '" value="' + esc(value) + '" placeholder="' + esc(placeholder) + '" autocomplete="off" spellcheck="false">' + extra + '</span></label>';
    const press = (name, label, danger = false) => '<button type="button" class="cv-pop-item' + (danger ? ' cv-danger' : '') + '" data-hubble-own="A line of a list in the side panel, as a menu’s" data-hubble-key="side:' + name + '" data-side-do="' + name + '"><span>' + label + '</span></button>';
    const system = systemOf(row.id), up = minutesUp(row.id), limit = limitOf(row), upFor = up === null ? '' : up < 60 ? up + ' min' : up < 2880 ? Math.floor(up / 60) + ' h ' + up % 60 + ' min' : Math.floor(up / 1440) + ' days';
    const facts = [limit === undefined ? null : ['Cameras', holds(show, row, there.filter(camera => !camera.copy).length) + ' of ' + limit], system?.osVersion ? ['Firmware', system.osVersion.replace(/^CyanOS\s+/i, '')] : null, upFor && device(row.id)?.online ? ['Running for', upFor] : null, system?.restarts ? ['Software restarts', String(system.restarts)] : null].filter(Boolean);
    return (facts.length ? '<dl class="cv-facts">' + facts.map(([name, value]) => '<dt>' + name + '</dt><dd>' + esc(value) + '</dd>').join('') + '</dl>' : '') + '<h3>Assigned cameras</h3>' + (on.length ? '<ul class="cv-side-list">' + on.map(camera => '<li><span>' + esc(camera.number + ' · ' + camera.name) + '</span><button type="button" data-hubble-button="quiet" data-side-do="unassign:' + esc(camera.id) + '" aria-label="Remove camera ' + esc(camera.number) + '">Remove</button></li>').join('') + '</ul>' : '<p class="cv-dim">None</p>') +
      (there.length ? '<h3>Existing cameras</h3><p class="cv-dim">On this controller and not on the sheet.</p><ul class="cv-side-list">' + there.map(camera => '<li><span>' + esc(camera.number + ' · ' + camera.name) + (camera.copy ? ' <small>REMI</small>' : '') + '</span>' + (camera.copy ? '' : '<button type="button" data-hubble-button="quiet" data-side-do="adopt:' + esc(camera.key) + '">Add to sheet</button>') + '<button type="button" data-hubble-button="danger" data-side-do="drop:' + esc(camera.key) + '">Delete</button></li>').join('') + '</ul>' : '') +
      '<h3>LAN IPs</h3><div class="cv-fields">' + field('lan', 'Main', lan, 'None') + row.extraLans.map((item, index) => field('extra:' + item.id, 'LAN IP ' + (index + 2), ipOf(item.address), '10.30.0.21', '<button type="button" data-hubble-button="quiet" data-icon-only="true" data-side-do="lan-remove:' + esc(item.id) + '" aria-label="Remove LAN IP ' + (index + 2) + '">' + icon('trash-2') + '</button>')).join('') + '</div><button type="button" data-hubble-button="other" data-hubble-key="side:lan-add" data-side-do="lan-add"' + (row.extraLans.length >= 7 ? ' disabled' : '') + '>' + icon('plus') + 'LAN IP</button>' +
      '<h3>WAN</h3>' + (row.confirmed && !wan ? '<p class="cv-dim">This controller has no WAN port.</p>' : '<div class="cv-choice" role="radiogroup" aria-label="WAN">' + [['off', 'Off'], ['dhcp', 'DHCP'], ['static', 'Static']].map(([value, label]) => '<button type="button" role="radio" data-hubble-own="One of a few, drawn as Hubble’s segmented choice" data-hubble-key="side:wan:' + value + '" data-side-do="wan:' + value + '" aria-checked="' + (mode === value || value === 'static' && sideWan === row.id || value === 'off' && !mode && sideWan !== row.id) + '">' + label + '</button>').join('') + '</div>' + (mode === 'static' || sideWan === row.id ? '<div class="cv-fields">' + field('wan-address', 'IP', wan?.address ?? '', '192.168.1.50/24') + field('wan-gateway', 'Gateway', wan?.gateway ?? '', '192.168.1.1') + field('wan-dns1', 'DNS 1', wan?.dns1 ?? '') + field('wan-dns2', 'DNS 2', wan?.dns2 ?? '') + '</div>' : '')) +
      '<h3 class="cv-side-switch">Custom connection IPs<span data-side-slot="custom"></span></h3>' +
      (custom ? '<div class="cv-fields">' + field('hubble-ip', 'Hubble IP', customDraft?.['hubble-ip'] ?? row.hubbleIp ?? '', automatic) + field('remi-ip', 'REMI IP', customDraft?.['remi-ip'] ?? (row.remiIp && row.remiIp !== row.hubbleIp ? row.remiIp : ''), 'Same as Hubble') + '</div><p class="cv-side-note" data-role="custom-note"' + (customNote ? ' data-tone="' + customNote.tone + '"' : '') + '>' + esc(customNote?.text ?? 'REMI IP: the address the Master and RCPs connect to.') + '</p><div class="cv-side-buttons"><button type="button" data-hubble-button="quiet" data-hubble-key="side:test" data-side-do="test">Test</button><button type="button" data-hubble-button="other" data-hubble-key="side:apply" data-side-do="apply">Apply</button></div>' : '<p class="cv-dim">Automatic. Hubble and REMI connect at ' + esc(automatic || hubbleAddress(row)) + '. Enable for RF links and VPNs.</p>') +
      '<h3>Controller</h3>' + (row.kind === 'RIO' && !on.length || row.spare ? press('assign', row.kind === 'RIO' ? 'Assign a camera…' : 'Assign…') : press('replace', 'Replace controller…')) + (row.kind === 'RIO' && on.length && show.controllers.some(item => item.kind === 'RIO' && item.id !== row.id && camerasOn(show, item.id).length) ? press('swap', 'Swap with another RIO…') : '') + press('open', 'Open web page') + press('clear', 'Clear controller…', true) + press('remove', 'Remove from Hubble…', true);
  }
  let sideWan = '';
  function paintSidePanel() {
    if (!sidePanelOn) return;
    const row = sidePanelOn === 'history' ? null : planController(sidePanelOn);
    if (sidePanelOn !== 'history' && !row?.serial) { closeSidePanel(); return; }
    // What is being typed is left as it is until the field is left.
    const active = document.activeElement;
    if (sideBody.contains(active) && active.matches('input') && (active.value !== active.defaultValue || active.hasAttribute('data-side-new'))) return;
    const markup = row ? controllerMarkup(row) : historyMarkup();
    if (sideBody.paintedMarkup !== markup) { sideBody.innerHTML = markup; sideBody.paintedMarkup = markup; sideBody.querySelector('[data-side-slot="custom"]')?.replaceWith(customSlot); customSwitch?.refresh(); icons(); }
    sidePanel?.update();
  }
  function saveSideField(input) {
    const id = sidePanelOn, row = planController(id), name = input.dataset.sideField, text = input.value.trim(), label = row && (row.kind === 'RIO' ? shortName(row.serial) : showName(show, row));
    if (!row) return;
    const address = { lan: 1, 'wan-gateway': 1, 'wan-dns1': 1, 'wan-dns2': 1 }[name] || name.startsWith('extra:') || name === 'wan-address';
    if (address && text && !ipv4(ipOf(text))) { refuseField(input, 'Not an IP address'); return; }
    if (name === 'hubble-ip' || name === 'remi-ip') return;
    if ((name === 'lan' || name.startsWith('extra:')) && text) { const holder = addressHolder(show, ipOf(text), { controller: id, camera: '' }); if (holder) { refuseField(input, ipOf(text) + ' is already assigned to ' + holder); return; } }
    if (name === 'lan') editPlan(label + ': LAN IP set to ' + (text || 'none'), plan => text ? setLan(plan, id, text) : noLan(plan, id));
    else if (name.startsWith('extra:')) editPlan(label + ': additional LAN IP ' + (text ? 'set to ' + text : 'removed'), plan => setExtraLans(plan, id, planExtra(plan, id).flatMap(item => item.id !== name.slice(6) ? [item] : text ? [{ ...item, address: text.includes('/') ? text : text + '/16' }] : [])));
    else if (name.startsWith('wan-')) { const held = { dhcp: false, address: '', gateway: '', dns1: '', dns2: '', ...wanOf(row) }, key = name.slice(4); editPlan(label + ': WAN changed', plan => setWan(plan, id, { ...held, dhcp: false, [key]: key === 'address' && text && !text.includes('/') ? text + '/24' : text })); }
  }
  const planExtra = (plan, id) => plan.controllers.find(item => item.id === id)?.extraLans ?? [];
  sideBody.addEventListener('change', event => { if (event.target.matches('[data-side-field]')) saveSideField(event.target); });
  // Custom IPs are kept as typed until Apply, whatever is drawn meanwhile.
  sideBody.addEventListener('input', event => { const name = event.target.dataset?.sideField; if (name === 'hubble-ip' || name === 'remi-ip') customDraft = { ...customDraft, [name]: event.target.value }; });
  sideBody.addEventListener('focusout', () => setTimeout(paintSidePanel, 0));
  sideBody.addEventListener('keydown', event => { if (event.key === 'Enter' && event.target.matches('[data-side-field]')) { event.preventDefault(); if (['hubble-ip', 'remi-ip'].includes(event.target.dataset.sideField)) void sideDo('apply', event.target); else event.target.blur(); } });
  sideBody.addEventListener('click', event => { const button = event.target.closest('[data-side-do]'); if (button && !button.disabled) void sideDo(button.dataset.sideDo, button); });
  async function sideDo(what, button) {
    const id = sidePanelOn, row = planController(id), label = row && (row.kind === 'RIO' ? shortName(row.serial) : showName(show, row)), [name, at] = [what.split(':')[0], what.slice(what.indexOf(':') + 1)];
    if (!row) return;
    const typed = field => sideBody.querySelector('[data-side-field="' + field + '"]')?.value.trim() ?? '', note = (text, tone = '') => { customNote = { text, tone }; const place = sideBody.querySelector('[data-role="custom-note"]'); if (place) { setText(place, text); setAttr(place, 'data-tone', tone); } };
    switch (name) {
      case 'unassign': { const camera = planCamera(at); if (camera) editPlan(label + ' removed from camera ' + camera.number, plan => unassignCamera(plan, at), { undo: true }); break; }
      case 'adopt': {
        const found = observed.existing?.[id]?.find(item => item.key === at);
        if (!found) return;
        try { const { values } = await moduleBridge.existingValues(id, at); if (values) editPlan('Camera ' + found.number + ' · ' + found.name + ' added to the sheet', plan => adoptCamera(plan, 'camera-' + crypto.randomUUID(), id, { key: at, number: found.number, name: found.name, values }), { undo: true }); }
        catch (error) { failureToast('That camera could not be read', { detail: error?.message }); }
        break;
      }
      case 'drop': { const found = observed.existing?.[id]?.filter(item => item.key === at) ?? []; if (found.length) editPlan('Camera ' + found[0].number + ' will be deleted from ' + label + ' on Send all', plan => deleteExisting(plan, id, found), { undo: true }); break; }
      case 'lan-add': { const made = 'lan-' + crypto.randomUUID().slice(0, 8); sideBody.querySelector('.cv-fields').insertAdjacentHTML('beforeend', '<label>LAN IP ' + (row.extraLans.length + 2) + '<span><input data-hubble-field data-side-new="' + made + '" placeholder="10.30.0.21" autocomplete="off" spellcheck="false"></span></label>'); sideBody.paintedMarkup = null; const input = sideBody.querySelector('[data-side-new]'); button.disabled = true; input.focus();
        input.addEventListener('change', () => { const text = input.value.trim(); if (!text) return; if (!ipv4(ipOf(text))) { refuseField(input, 'Not an IP address'); return; } const holder = addressHolder(show, ipOf(text), { controller: '', camera: '' }); if (holder) { refuseField(input, ipOf(text) + ' is already assigned to ' + holder); return; } input.defaultValue = input.value; editPlan(label + ': additional LAN IP ' + ipOf(text), plan => setExtraLans(plan, id, [...planExtra(plan, id), { id: made, address: text.includes('/') ? text : text + '/16' }]), { undo: true }); });
        input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); input.blur(); } }); break; }
      case 'lan-remove': editPlan(label + ': additional LAN IP removed', plan => setExtraLans(plan, id, planExtra(plan, id).filter(item => item.id !== at)), { undo: true }); break;
      case 'wan': {
        const held = { dhcp: false, address: '', gateway: '', dns1: '', dns2: '', ...wanOf(row) };
        if (at === 'static') { sideWan = id; if (held.dhcp) editPlan(label + ': WAN set to Static', plan => setWan(plan, id, { ...held, dhcp: false })); else { sideBody.paintedMarkup = null; paintSidePanel(); } sideBody.querySelector('[data-side-field="wan-address"]')?.focus(); break; }
        sideWan = '';
        editPlan(label + ': WAN ' + (at === 'dhcp' ? 'set to DHCP' : 'off'), plan => setWan(plan, id, at === 'dhcp' ? { ...held, dhcp: true, address: '', gateway: '', dns1: '', dns2: '' } : { dhcp: false, address: '', gateway: '', dns1: '', dns2: '' })); sideBody.paintedMarkup = null; paintSidePanel(); break;
      }
      case 'custom': customNote = null; customDraft = null; if (row.hubbleIp || row.remiIp) { customOpen = false; editPlan(label + ' set to automatic connection IPs', plan => setAddresses(plan, id, '', ''), { undo: true }); } else { customOpen = !customOpen; paintSidePanel(); if (customOpen) sideBody.querySelector('[data-side-field="hubble-ip"]')?.focus(); } break;
      case 'test': {
        const address = typed('hubble-ip') || baseFromSerial(row.serial);
        if (!ipv4(address)) { note('Not an IP address', 'bad'); break; }
        note('Looking for it at ' + address + '…');
        try { const serial = await moduleBridge.serialAt(address); note(!serial ? 'No controller answered at ' + address : serial.toUpperCase() === row.serial.toUpperCase() ? row.serial + ' responded at ' + address + '. The REMI IP is verified by the Master after Send all.' : serial + ' responded at ' + address + ', not ' + row.serial, serial && serial.toUpperCase() === row.serial.toUpperCase() ? 'good' : 'bad'); }
        catch (error) { note(error?.message || 'No controller answered at ' + address, 'bad'); }
        break;
      }
      case 'apply': {
        const hubble = typed('hubble-ip'), remi = typed('remi-ip');
        if (hubble && !ipv4(hubble) || remi && !ipv4(remi)) { note('Not an IP address', 'bad'); break; }
        customDraft = null; customOpen = false; customNote = null; sideBody.paintedMarkup = null; editPlan(label + (hubble || remi ? ' custom connection IPs saved. REMI is rebuilt on Send all' : ' set to automatic connection IPs'), plan => setAddresses(plan, id, hubble, remi || hubble), { undo: true }); break;
      }
      case 'assign': void openAssign({ id }); break;
      case 'replace': openReplaceMenu(button, id); break;
      case 'swap': openSwapMenu(button, id); break;
      case 'open': openDevicePage(hubbleAddress(row)); break;
      case 'clear': void askClearController(id); break;
      case 'remove': void askRemoveController(id); break;
    }
  }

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
        body += '<tr class="hc-camera-section-row"><td class="hc-camera-frozen hc-camera-section-label" data-hubble-lane-header data-hubble-frozen="edge" style="left:0;--hubble-frozen-left:0px" role="rowheader">' + (band.axis ? '<div data-axis-header="' + band.axis + '"></div>' : esc(band.label)) + '</td>' + (rows.length ? '<td class="hc-camera-section-rest" data-hubble-lane-header colspan="' + rows.length + '">' + (band.axis === 'controller' ? masterPicker() : band.axis === 'remi' ? '<button type="button" class="cv-add-rcp" data-hubble-button="quiet" data-hubble-key="add-rcp" data-action="add-rcp">+ RCP</button>' : '') + '</td>' : '') + '</tr>';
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
    if(field==='port')return cameraPort(camera);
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
    if(column.id==='remiMaster'||String(column.id).startsWith('remi:'))return remiHeading(column);
    if(!cameraSortFields.includes(column.id))return esc(column.label);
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
    if(!camera?.device)return planCamera(camera?.id)?.type==='RIO';
    const controller=device(camera?.device);
    return !!controller&&(/^CY-RIO-/i.test(String(controller.serial??''))||controller.kind==='RIO');
  }
  // Every RIO has the same two lens ports, so a RIO's list never waits on the RIO.
  function ownLensPorts(camera){
    return cameraRio(camera)?[1,2].map(port=>choiceEntry(portLabel(port))):[];
  }
  // Why a camera's Lens connection offers no port: Port 1 and Port 2 are a RIO's own, and an RCP or a Gateway lists
  // the connections it has only once it answers. Short, so the choice stays one line in Hubble's list.
  function lensPortsNote(camera){
    return cameraRio(camera)?'':'Port 1 needs a RIO';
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
      // With nothing but None to pick, None says why in the list (asked Dec 14, 2026, of a camera on a Gateway that
      // was offline: "why cant i set it to port 1?", "lets put a little note about that", "in the none field"). It is
      // in the choice's own words because Hubble's list for one choice draws no note beside a choice; the cell still
      // reads None (`cell`).
      const why=entries.length===1?lensPortsNote(camera):'';
      if(why)entries=[{...choiceEntry('None','None · '+why),cell:'None'}];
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
    const chosen=cameraCellChoices(camera,field).find(option=>option.value===value),label=chosen?.cell??chosen?.label??value;
    return '<span class="cv-cell-value hc-choice-cell" data-row="'+esc(camera.id)+'" data-field="'+field+'" data-camera-choice data-value="'+esc(value)+'"'+(inactive?' data-cv-off':'')+'>'+(inactive?'':sheetText(label))+'</span>';
  }
  function cameraChoiceProvider(camera, field, context){
    let request;
    let warning = '';
    let reported = false;
    // Where the list came from is not said in a toast: the list opened, so nothing the operator asked for failed
    // (the owner's rule, Dec 14, 2026).
    const tell = message => { if(message&&!reported) reported = true; };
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
      const id = editedSheet(row.device);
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

  // ── Sending ──
  // Send, Not sent and how a send is going are in the page's header. The worker sends and says how far it is, so closing the
  // page stops nothing, and every window shows the same.
  /** A question with more than one way to go on. Resolves to the id of the button pressed, or null. */
  function askChoice({ title, message = '', body, actions, size }) {
    const words = document.createElement('div');
    if (message) words.innerHTML = '<p data-hubble-dialog-text>' + esc(message) + '</p>';
    if (body) words.append(body);
    return mountDialog({ title, body: words, actions, ...(size ? { size } : {}), onError: error => console.error('Cyanview:', error) }).closed;
  }
  const sendingNow = () => sendState.state !== 'idle';
  const headerSlot = root.querySelector('[data-slot="send-mode"]').closest('[data-role="send-mode-control"]');
  headerSlot.insertAdjacentHTML('beforebegin', '<span class="cv-send-progress" data-role="send-progress" role="status"></span><button type="button" data-hubble-button="quiet" data-hubble-key="stop-send" data-action="stop-send" hidden>Stop</button>' +
    '<button type="button" class="hc-pending-toggle" data-hubble-button="quiet" data-hubble-key="not-sent" data-hubble-count="0" data-action="toggle-pending-sends" aria-haspopup="dialog">Not sent</button>');
  headerSlot.insertAdjacentHTML('afterend', '<button type="button" data-hubble-button="main" data-hubble-key="send-all" data-busy-verb="Sending" data-action="send-all-pending">' + icon('send') + 'Send all</button>');
  const pendingAside = document.createElement('div');
  pendingAside.className = 'hc-pending-sends'; pendingAside.dataset.role = 'pending-sends';
  pendingAside.innerHTML = '<h3 class="cv-pop-title">Pending changes</h3><div class="hc-pending-list" data-hubble-region data-role="pending-sends-list"></div><footer class="cv-pop-foot"><button type="button" data-hubble-button="danger" data-hubble-key="cancel-all-pending" data-action="cancel-all-pending">Discard all changes</button><span data-hubble-spacer></span><button type="button" data-hubble-button="main" data-hubble-key="send-all-panel" data-busy-verb="Sending" data-action="send-all-pending">Send all</button></footer>';
  let pendingGroups = [];
  // Changes of another kind that wait here too, from a part of the page of its own (Panel settings). Each kind lists its
  // groups and draws, sends and cancels them.
  var extraPendingKinds = extraPendingKinds || [];
  const extraPendingGroups = () => extraPendingKinds.flatMap(kind => kind.groups().map(group => ({ kind, group })));
  const pendingTotal = () => pendingGroups.reduce((sum, group) => sum + group.lines.length, 0) + extraPendingGroups().reduce((sum, item) => sum + item.kind.count(item.group), 0);
  // The list hangs from Not sent in the header, so it is in one place on every tab.
  const pendingPopover = mountPopover({ anchor: action('toggle-pending-sends'), body: pendingAside, label: 'Pending changes', align: 'end', width: 440, onOpen: () => paintPendingSends(), onError: error => console.error('Cyanview:', error) });
  function setPendingSendsOpen(open) { if (open) pendingPopover.open(); else pendingPopover.close(); }
  let pendingQueued = false;
  function schedulePendingSends() { if (pendingQueued) return; pendingQueued = true; queueMicrotask(() => { pendingQueued = false; paintPendingSends(); }); }
  function pendingSendCounts() { return { total: pendingTotal(), sending: Object.values(sendState.cameras).filter(row => row.active).length }; }
  function paintPendingSends() {
    pendingGroups = planLoaded ? changeGroups(show, planLive) : [];
    const total = pendingTotal(), toggle = action('toggle-pending-sends'), list = pendingAside.querySelector('[data-role="pending-sends-list"]');
    setAttr(toggle, 'data-hubble-count', total); setAttr(toggle, 'data-pending', String(total > 0)); setAttr(toggle, 'aria-label', 'Not sent, ' + total); toggle.disabled = !total;
    if (!total && pendingPopover.isOpen()) pendingPopover.close();
    for (const button of root.querySelectorAll('[data-action="send-all-pending"]')) { setButtonBusy(button, sendState.state === 'sending'); button.disabled = !total && !sendingNow(); }
    const line = (group, row) => '<li class="hc-pending-line" data-change="' + esc(row.id) + '"><span class="hc-pending-name">' + esc(row.text) + '</span>' + (row.was === undefined ? '' : '<span class="hc-pending-values"><span>' + esc(row.was) + '</span> → <strong>' + esc(row.now) + '</strong></span>') + (row.cancel ? '<button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="cancel:' + esc(row.id) + '" data-action="cancel-change" data-group="' + esc(group.id) + '" data-change="' + esc(row.id) + '" aria-label="' + esc('Cancel ' + row.text + ', ' + group.title) + '">' + icon('undo-2') + '</button>' : '') + '</li>';
    const extras = extraPendingGroups().map(item => item.kind.markup(item.group)).join(''), markup = total ? extras + pendingGroups.map(group => '<section class="hc-pending-group" data-pending-group="' + esc(group.id) + '"><header><strong>' + esc(group.title) + '</strong>' + (group.waits ? '<span data-hubble-tag data-tone="off">Waiting for ' + esc(group.waits) + '</span>' : '') + '<span data-hubble-spacer></span>' + (group.lines.some(row => row.cancel) ? '<button type="button" data-hubble-button="quiet" data-hubble-key="cancel-group:' + esc(group.id) + '" data-action="cancel-group" data-group="' + esc(group.id) + '">Cancel</button>' : '') +
      (group.kind === 'camera' ? '<button type="button" data-hubble-button="quiet" data-hubble-key="send-group:' + esc(group.id) + '" data-action="send-group" data-group="' + esc(group.id) + '">Send</button>' : '') + '</header><ul>' + group.lines.map(row => line(group, row)).join('') + '</ul></section>').join('') : '<p data-hubble-empty>Everything is on the controllers.</p>';
    if (list.paintedMarkup !== markup) { list.innerHTML = markup; list.paintedMarkup = markup; icons(); }
    pendingPopover.update();
    const wrong = planLoaded ? show.cameras.filter(camera => { const ip = String(camera.settings.ip ?? '').trim(); return ip && !ipv4(ip) || camera.type === 'RIO' && lanText(show, camera).invalid; }).map(camera => camera.number) : [];
    setText($('pending-summary'), wrong.length ? (wrong.length > 1 ? 'Cameras ' : 'Camera ') + listWords(wrong) + ': invalid setting' : sendingNow() ? 'Sending' : total ? total + ' not sent' : planLoaded && show.cameras.some(camera => camera.confirmed) ? 'All changes verified' : '');
    setAttr($('pending-summary'), 'data-tone', wrong.length ? 'failure' : total ? 'attention' : null);
  }

  /** Which of the cameras a send would interrupt are recording. */
  const recordingCameras = ids => ids.filter(id => cameraControlState.cameras?.[id]?.recording === 'recording').map(planCamera).filter(Boolean);
  async function startSend(what) {
    if (tourSampleActive) { toast(TOUR_SAMPLE_NOTICE); return; }
    keepRows();
    if (what === 'all') { for (const kind of extraPendingKinds) void kind.sendAll(); if (!pendingGroups.length) return; }
    const scope = what === 'all' ? undefined : scopeOf(show, what.cameras, what.settings, what.controllers), touched = interrupts(show, scope), recording = recordingCameras(touched);
    if (recording.length) {
      const busy = new Set(recording.map(row => row.id)), others = (what === 'all' ? pendingGroups.filter(group => group.kind === 'camera').map(group => group.id) : [...what.cameras]).filter(id => !busy.has(id)), one = recording.length === 1;
      const answer = await askChoice({ title: (one ? 'Camera ' : 'Cameras ') + listWords(recording.map(row => row.number)) + (one ? ' is recording' : ' are recording'), message: 'Sending interrupts RCP control of ' + (one ? 'this camera' : 'these cameras') + ' for a few seconds.', actions: [{ id: 'all', label: 'Send anyway', kind: 'danger' }, ...(others.length ? [{ id: 'rest', label: 'Send other cameras', kind: 'main' }] : [])] });
      if (!answer) return;
      if (answer === 'rest') what = { cameras: others, settings: what.settings, controllers: what.controllers };
    }
    try { remember(); sendMine = true; await moduleBridge.sendStart(what === 'all' ? { scope: 'all' } : { cameras: [...what.cameras], settings: what.settings === true, controllers: what.controllers ?? [] }); }
    catch (error) { failureToast('That could not be sent', { detail: error?.message }); }
  }
  // Auto send takes a camera's settings as they are typed. Type, controller, Master and clear changes wait for Send all.
  const autoSending = new Set(); let autoSendTimer = null;
  function autoSend(ids) {
    if (tourSampleActive || ui.sendMode !== 'Auto send' || !moduleBridge || moduleBridge.preview) return;
    for (const id of ids) { const camera = planCamera(id); if (camera?.confirmed && !cameraRowInvalid(cameras.find(row => row.id === id))) autoSending.add(id); }
    if (!autoSending.size) return;
    clearTimeout(autoSendTimer);
    autoSendTimer = setTimeout(() => { const due = [...autoSending].filter(id => cameraDifference(show, planCamera(id) ?? { confirmed: null, settings: {} }).fields?.length); autoSending.clear(); if (due.length) void startSend({ cameras: due, settings: true }); }, 60);
  }
  const cameraRowInvalid = row => !row || !!valid(row, 'camera', [...row.dirty]);
  const sendItems = async () => {};

  let sendFailuresSaid = new Set(), interruptedSaid = false, sendSeen = new Set(), sendStarted = 0, sendMine = false, sentNote = '', sentNoteTimer = null;
  function sayProgress(markup) { const at = $('send-progress'); if (at.paintedMarkup !== markup) { at.innerHTML = markup; at.paintedMarkup = markup; } }
  function clearSentNote() { if (!sentNote) return; sentNote = ''; clearTimeout(sentNoteTimer); if (!sendingNow()) sayProgress(''); }
  function saySent(words) { sentNote = words; clearTimeout(sentNoteTimer); sentNoteTimer = setTimeout(clearSentNote, 30000); sayProgress('<span class="cv-dim">' + esc(words) + '</span>'); }
  function paintProgress(next) {
    if (next.state === 'idle') { if (!sentNote) sayProgress(''); return; }
    if (next.state === 'stopping') { sayProgress('<b>Stopping</b>'); return; }
    if (next.state === 'waiting') { const ids = [...new Set([...Object.values(next.cameras), ...Object.values(next.controllers)].map(row => row.waits).filter(Boolean))]; sayProgress('<span class="cv-warn">Waiting for ' + esc(listWords(ids.map(id => planController(id) ? spokenName(show, planController(id)) : id))) + '</span>'); return; }
    // What is left is told by how long the steps so far took, once there are some.
    const elapsed = performance.now() - sendStarted, gone = next.done + (next.part || 0), left = next.done >= 2 ? Math.max(1, Math.ceil(elapsed / gone * (next.total - gone) / 1000)) : 0;
    sayProgress('<b>Sending ' + (sendSeen.size ? countOf(sendSeen.size, 'camera') : 'changes') + '</b><progress data-hubble-progress max="' + Math.max(1, next.total) + '" value="' + (next.done + (next.part || 0)) + '" aria-label="Sending"></progress><span class="cv-dim">' + (left ? 'about ' + left + ' s left' : next.done + ' of ' + next.total) + '</span>');
  }
  function takeSendState(next) {
    if (JSON.stringify(next) === JSON.stringify(sendState)) return;
    const before = sendState, heard = before.run !== undefined, fresh = next.run !== before.run; sendState = { steps: {}, sent: [], ...next };
    if (fresh && (next.state !== 'idle' || heard)) { sendSeen = new Set(); sendStarted = performance.now(); sentNote = ''; sendFailuresSaid = new Set(); }
    for (const id of [...Object.keys(next.cameras), ...sendState.sent]) sendSeen.add(id);
    for (const row of cameras) row.jobs = sendingNow() && next.cameras[row.id]?.active ? 1 : 0;
    // A row drawn while it was sending has its delete button off, and the rows aren't drawn again when that ends.
    const working = new Set(cameras.filter(row => row.jobs).map(row => row.id)); for (const bin of root.querySelectorAll('button[data-clear-row]')) bin.disabled = working.has(bin.dataset.clearRow);
    paintProgress(next);
    const stop = action('stop-send'); stop.hidden = !sendingNow(); stop.disabled = next.state === 'stopping'; setText(stop, next.state === 'waiting' ? 'Cancel' : 'Stop');
    // One that was over before this page heard of it has ended all the same.
    if (next.state === 'idle' && (before.state !== 'idle' || heard && fresh)) sendEnded(before, sendState);
    if (next.interrupted && !interruptedSaid) { interruptedSaid = true; toast('Sending was interrupted. Completed steps are kept, and the rest is under Not sent.'); void moduleBridge.sendSeen?.(); }
    paintSync(); schedulePendingSends(); paintSending(); paintSyncSteps(); renderDeviceSheet();
  }
  /** What a send came to, in the header and in History, and what failed in one message. */
  function sendEnded(before, next) {
    const failed = Object.entries(next.failed), sent = next.sent.filter(id => !next.failed[id]).length, stopped = before.state === 'stopping' && before.done < before.total, seconds = Math.max(1, Math.round((next.ms ?? performance.now() - sendStarted) / 1000));
    const words = (stopped ? 'Stopped. ' : '') + (sent && !stopped ? 'Sent ' + countOf(sent, 'camera') + ' in ' + seconds + ' s' : stopped ? 'Remaining changes not sent' : failed.length ? '' : 'Sent');
    if (words) saySent(words);
    clearedToRemove(next);
    if (sendMine) { sendMine = false; show = remembered(show, (stopped ? 'Stopped sending' : sent ? 'Sent ' + countOf(sent, 'camera') + ' in ' + seconds + ' s' : 'Sent changes') + (failed.length ? ', ' + failed.length + ' failed' : '')); rememberPage(); paintSidePanel(); }
    if (!failed.length) return;
    for (const [id, why] of failed) sendFailuresSaid.add(id + why);
    const named = id => planCamera(id) ? 'Camera ' + planCamera(id).number : planController(id) ? spokenName(show, planController(id)) : 'A change', ids = failed.map(([id]) => id).filter(id => planCamera(id)), first = ids[0];
    const held = failed.map(([id, why]) => heldAddress(why, id)).find(Boolean);
    void hubbleToast({ kind: 'failure', title: failed.length === 1 ? named(failed[0][0]) + ' was not fully configured' : failed.length + (ids.length === failed.length ? ' cameras' : ' changes') + ' were not fully configured',
      message: (failed.length === 1 ? whyWords(failed[0][1]) : failed.slice(0, 4).map(([id, why]) => named(id) + ': ' + whyWords(why)).join('. ') + (failed.length > 4 ? '. And ' + (failed.length - 4) + ' more' : '')) + '. All previous steps completed.',
      actions: [held ? { label: 'Remove it from ' + shortName(held.serial) + '…', onPress: () => void freeAddress(held) } : { label: failed.length === 1 ? 'Retry' : 'Retry all', onPress: () => void startSend(ids.length === failed.length ? { cameras: ids } : 'all') }, ...(first ? [{ label: 'Show camera', onPress: () => showCamera(first) }] : [])] });
  }
  // An address that a controller outside Devices still has: the one that was there before, as a rule, taken out of Hubble with
  // its camera and LAN IP still on it.
  const heldAddress = (why, id) => { const said = /can’t have (\S+): (CY-\S+) has it/.exec(why ?? ''); return said ? { address: said[1], serial: said[2], wants: planController(id)?.id ?? (planCamera(id) ? hostOf(show, planCamera(id))?.id : '') } : null; };
  const whyWords = why => why.replace(/CY-[A-Z]+-\d+-\d+/g, serial => shortName(serial)) + (/can’t have \S+: CY-/.test(why) ? ', and it isn’t in Devices' : '');
  /** Who gives up a LAN IP two controllers have: the one the plan doesn't give it to, or else the other one. */
  function lanToFree(clash) {
    const plans = id => { const row = planController(id); return !!row && !row.untouched && [lanOf(show, row), ...row.extraLans.map(lan => lan.address)].some(lan => ipOf(lan) === clash.address); };
    if (!clash.id || !plans(clash.id) || plans(clash.wants)) return clash;
    const mine = planController(clash.wants);
    return { ...clash, id: clash.wants, serial: mine.serial, wants: clash.id };
  }
  async function freeAddress(held) {
    const name = shortName(held.serial), target = planController(held.wants), then = target ? ' Then ' + spokenName(show, target) + ' can use it.' : '', cameras = target ? camerasOn(show, target.id).map(row => row.id) : [];
    if (held.id) {
      if (await askChoice({ title: 'Remove ' + held.address + ' from ' + name + '?', message: 'Its cameras stay on it.' + then, actions: [{ id: 'lan', label: 'Remove LAN IP', kind: 'danger' }] }) !== 'lan') return;
      try { await moduleBridge.takeLans(held.id); } catch (error) { failureToast(name + ' could not be read', { detail: error?.message }); return; }
      // It may be in the plan, or only on the controller. Then nothing in the plan changes, and a send takes it off.
      if (!samePlans(dropLan(show, held.id, held.address), show) && editPlan('Removed LAN IP ' + held.address + ' from ' + name, plan => dropLan(plan, held.id, held.address))) return;
      void startSend({ cameras, controllers: [held.id, ...(target ? [target.id] : [])] });
      return;
    }
    const saved = (show.savedDevices ?? []).find(row => String(row.serial).toUpperCase() === held.serial.toUpperCase());
    // The address its serial gives is its own. The one in question can be answered by the other controller.
    let reply, failure;
    for (const address of new Set([baseFromSerial(held.serial), saved?.base, saved?.address, held.address].filter(Boolean))) {
      try { const answer = await moduleBridge.probe(address); if (answer.found.serial.toUpperCase() === held.serial.toUpperCase()) { reply = answer; break; } failure ??= shortName(answer.found.serial) + ' answered in place of it'; }
      catch (error) { failure ??= error?.message; }
    }
    if (!reply) { failureToast(name + ' could not be read', { detail: failure }); return; }
    const there = reply.existing.filter(row => !row.copy), on = there.map(row => row.number + ' · ' + row.name), moved = there.filter(row => show.cameras.some(camera => camera.number === String(row.number) && hostOf(show, camera)?.serial));
    const answer = await askChoice({ title: 'Remove ' + held.address + ' from ' + name + '?', message: (target ? spokenName(show, target) + ' can use it then. ' : '') + name + ' goes into Devices as a spare.' + (on.length ? ' It still has ' + listWords([...on.slice(0, 4), ...(on.length > 4 ? [(on.length - 4) + ' more'] : [])]) + (moved.length ? ', so clear it if ' + (moved.length === 1 ? 'that camera is' : 'those cameras are') + ' on another controller now.' : '.') : ''),
      actions: [...(on.length ? [{ id: 'clear', label: 'Clear ' + name, kind: 'danger' }] : []), { id: 'lan', label: 'Remove LAN IP only', kind: on.length ? 'quiet' : 'danger' }] });
    if (answer !== 'clear' && answer !== 'lan') return;
    const clear = answer === 'clear';
    if (!editPlan(name + ' added as a spare' + (clear ? ', to be cleared' : '. LAN IP ' + held.address + ' removed'), plan => { const next = withSaved(addController(plan, reply.found, { clear }), reply.found); return clear ? next : dropLan(next, reply.found.id, held.address); })) void startSend({ cameras, controllers: [reply.found.id, ...(target ? [target.id] : [])] });
  }
  // A clash is said once, when it is first seen. After that it is on the camera and in Devices.
  const clashesSaid = new Set();
  function noteClashes() {
    const now = new Map((observed.clashes ?? []).map(row => [row.address + ' ' + (row.outside ?? row.controllers.join(' ')), row]));
    for (const key of clashesSaid) if (!now.has(key)) clashesSaid.delete(key);
    for (const [key, row] of now) {
      if (clashesSaid.has(key)) continue;
      const clash = lanClashOf(row.controllers[0]);
      clashesSaid.add(key);
      if (!clash || clash.address !== row.address) continue;
      const free = lanToFree(clash);
      void hubbleToast({ kind: 'failure', title: spokenName(show, planController(row.controllers[0])) + ' and ' + clash.other + ' have the same LAN IP', message: row.address + '. Cameras on both can drop until one gives it up.', actions: [{ label: 'Remove it from ' + shortName(free.serial) + '…', onPress: () => void freeAddress(free) }] });
    }
  }
  function showCamera(id) {
    setTab('setup');
    const cell = root.querySelector('table[data-camera-device="' + cameraSetupSheet + '"] td[data-camera="' + CSS.escape(id) + '"][data-column="source"]');
    cell?.scrollIntoView({ block: 'center', inline: 'nearest' });
    const sheet = cell && cameraSheets.get(cell.closest('table')), at = cell && cameraAddress(cell);
    if (at) sheet?.controls?.select(at, at);
  }
  /** Cells being written pulse, on the sheet only: a veil over the cell, since the cell itself is Hubble's to draw. */
  function paintSending() {
    for (const cell of root.querySelectorAll('table[data-camera-device] td[data-camera]')) {
      const active = sendingNow() && sendState.cameras[cell.dataset.camera]?.active && cell.classList.contains('hc-changed'), veil = cell.querySelector(':scope > .cv-writing');
      if (active && !veil) cell.insertAdjacentHTML('beforeend', '<i class="cv-writing" data-hubble-own="A cell being written to its controller pulses" aria-hidden="true"></i>'); else if (!active) veil?.remove();
    }
  }
  // ── Sync ──
  const syncTones = { sync: 'ok', unchecked: 'ok', 'not-sent': 'wait', queued: 'wait', sending: 'go', pending: 'wait', elsewhere: 'ask', unassigned: 'ask', differs: 'bad', missing: 'bad', unlinked: 'bad', failed: 'bad', problem: 'bad', 'not-working': 'ask' };
  const stepMarks = { done: 'd', active: 'a', next: 'w', failed: 'x' };
  const stepBars = rows => rows?.length ? '<span class="cv-segs" data-hubble-own="One bar for each step of a camera’s send, which the kit’s progress bar can’t show" aria-hidden="true">' + rows.map(row => '<i class="' + stepMarks[row[1]] + '"' + (row[1] === 'active' ? ' style="--cv-part:' + Math.round((row[2] || 0) * 100) + '%"' : '') + '></i>').join('') + '</span>' : '';
  function syncMarkup(row) {
    const camera = planCamera(row.id);
    if (!camera) return '';
    const said = syncText(show, camera, planLive, sendState);
    return '<button type="button" class="cv-sync" tabindex="-1" data-tone="' + syncTones[said.state] + '" data-action="open-sync" data-camera-id="' + esc(row.id) + '"><span>' + esc(said.text) + '</span>' + (sendingNow() ? stepBars(sendState.steps?.[row.id]) : '') + '</button>';
  }
  function paintSync() {
    for (const row of cameras) { const markup = syncMarkup(row); for (const cell of root.querySelectorAll('[data-sync-id="' + CSS.escape(row.id) + '"]')) if (cell.paintedMarkup !== markup) { const held = cell.firstElementChild, made = document.createElement('template'); made.innerHTML = markup; const next = made.content.firstElementChild; if (held?.classList.contains('cv-sync') && next) { held.dataset.tone = next.dataset.tone; held.replaceChildren(...next.childNodes); } else cell.innerHTML = markup; cell.paintedMarkup = markup; } }
    refreshCameraStates();
  }
  const syncResult = () => 'In sync';
  // A press on Sync shows every step of that camera, or what is to be decided about it.
  let syncSteps = null;
  function syncStepsMarkup(id) {
    const camera = planCamera(id), host = camera && hostOf(show, camera), seen = observed.cameras?.[id], failed = sendState.failed[id] ?? (host?.kind === 'RIO' ? sendState.failed[host.id] : undefined), rows = sendState.steps?.[id] ?? [], step = sendState.cameras[id];
    if (!camera) return '';
    const title = words => '<h3 class="cv-pop-title">' + esc(words) + '</h3>', press = (name, label, note = '', danger = false) => '<button type="button" class="cv-pop-item' + (danger ? ' cv-danger' : '') + '" data-hubble-own="A line of a list in Hubble’s popover, as a menu’s" data-hubble-key="sync:' + name + '" data-sync-do="' + name + '"><span>' + esc(label) + '</span>' + (note ? '<small>' + esc(note) + '</small>' : '') + '</button>';
    const line = (mark, words, note, tone) => '<li data-tone="' + tone + '"><span aria-hidden="true">' + mark + '</span><span>' + esc(words) + '</span><small>' + esc(note) + '</small></li>';
    if (sendingNow() && rows.length) return title('Camera ' + camera.number + ', in order') + '<ol class="cv-steps">' + rows.map(([words, at, ms]) => line({ done: '✓', active: '●', next: '○', failed: '!' }[at], words, at === 'done' ? (ms / 1000).toFixed(1) + ' s' : at === 'active' ? 'sending' : at === 'failed' ? 'no response' : step?.waits ? 'waiting' : 'queued', at)).join('') + '</ol>' + (step?.waits ? press('cancel', 'Cancel sending camera ' + camera.number) : '');
    const wrong = syncText(show, camera, planLive, sendState).problem;
    const clash = wrong?.kind === 'lan-clash' && host && lanClashOf(host.id);
    if (clash) { const free = lanToFree(clash); return title(wrong.detail) + '<p class="cv-pop-note">' + esc(wrong.check[0]) + '.' + (clash.cameras.length ? ' ' + esc(clash.other) + ' isn’t in Devices, and has ' + esc(listWords(clash.cameras.slice(0, 4))) + '.' : clash.id ? '' : ' ' + esc(clash.other) + ' isn’t in Devices.') + '</p>' + press('free-clash', 'Remove ' + clash.address + ' from ' + shortName(free.serial) + '…', '', true) + press('settings', 'Settings for ' + spokenName(show, host) + '…'); }
    if (wrong) return title(wrong.detail) + '<p class="cv-pop-note">Check:</p><ol class="cv-steps">' + wrong.check.map(words => line('•', words, '', 'next')).join('') + '</ol>' + (host?.serial ? press('settings', 'Settings for ' + spokenName(show, host) + '…') : '');
    const where = seen && planController(seen.controller) ? spokenName(show, planController(seen.controller)) : 'its controller';
    if (seen?.kind === 'differs') {
      const fields = Object.keys(seen.values ?? {}), said = field => field === 'password' ? 'another password' : String(seen.values[field] ?? ''), now = field => field === 'password' ? '' : String(field === 'number' ? camera.number : field === 'name' ? camera.name : camera.settings[field] ?? ''), one = fields.length === 1 ? fields[0] : '';
      return title(one ? where + ' has ' + settingWord(one).replace(/^[A-Z](?=[a-z])/, letter => letter.toLowerCase()) + ' ' + said(one) : where + ' has other values for ' + listWords(fields.map(settingWord))) + press('keep', 'Keep sheet value' + (one ? '' : 's'), one && now(one)) + press('use', 'Use controller value' + (one ? '' : 's'), one && said(one));
    }
    if (seen?.kind === 'missing') return title('Camera ' + camera.number + ' was deleted from ' + where) + press('restore', 'Restore to controller', 'on Send all') + press('delete', 'Delete from sheet', '', true);
    if (seen) return title('Master cannot reach ' + (host ? spokenName(show, host) : where)) + press('restore', 'Retry', 'on Send all') + (host?.serial ? press('settings', 'Connection settings…') : '');
    const held = failed && heldAddress(failed, host?.id);
    if (held) return title(whyWords(failed)) + '<p class="cv-pop-note">' + esc(shortName(held.serial)) + ' isn’t in Devices, so Hubble leaves it alone until you say so.</p>' + press('free', 'Remove ' + held.address + ' from ' + shortName(held.serial) + '…', '', true) + press('retry', 'Retry');
    if (failed) return title(whyWords(failed)) + (camera.confirmed?.partial ? '<p class="cv-pop-note">Camera ' + esc(camera.number) + ' is partially configured.</p>' : '') + press('retry', camera.confirmed?.partial ? 'Complete configuration' : 'Retry step');
    if (!host?.serial) return title('Camera ' + camera.number + ' has no controller assigned') + press('assign', 'Assign controller…');
    const group = changeGroups(show, planLive).find(item => item.id === id), network = changeGroups(show, planLive).find(item => item.id === 'controller:' + host.id), lines = [...(group?.lines ?? []), ...(host.kind === 'RIO' ? network?.lines ?? [] : [])];
    return lines.length ? title('Camera ' + camera.number + ', not sent') + '<ol class="cv-steps">' + lines.map(item => line('○', item.text, item.now ?? '', 'next')).join('') + '</ol>' + press('send', 'Send camera ' + camera.number) : title('Camera ' + camera.number) + '<ol class="cv-steps">' + line('✓', 'Matches ' + spokenName(show, host), '', 'done') + '</ol>';
  }
  function paintSyncSteps() { if (!syncSteps) return; const markup = syncStepsMarkup(syncSteps.id); if (syncSteps.body.paintedMarkup !== markup) { syncSteps.body.innerHTML = markup; syncSteps.body.paintedMarkup = markup; syncSteps.popover?.update(); } }
  function openSyncSteps(button) {
    if (syncSteps?.button === button) return;
    syncSteps?.popover.dispose();
    const mine = syncSteps = { id: button.dataset.cameraId, button, body: document.createElement('div'), popover: null };
    mine.body.className = 'cv-sync-steps';
    paintSyncSteps();
    mine.popover = mountPopover({ anchor: button, body: mine.body, label: 'Sync', width: 330, onClose: () => setTimeout(() => { if (syncSteps === mine) syncSteps = null; mine.popover.dispose(); }, 0), onError: error => console.error('Cyanview:', error) });
    mine.body.addEventListener('click', event => { const pressed = event.target.closest('[data-sync-do]'); if (pressed) { mine.popover.close(); setTimeout(() => syncDo(pressed.dataset.syncDo, mine.id), 0); } });
    mine.popover.open();
  }
  function syncDo(what, id) {
    const camera = planCamera(id), host = camera && hostOf(show, camera);
    if (!camera) return;
    if (what === 'keep' || what === 'use') void resolveDifference(id, what === 'use');
    else if (what === 'restore') editPlan('Camera ' + camera.number + ' will be reconfigured on Send all', plan => restoreToController(plan, id), { undo: true });
    else if (what === 'delete') void deleteCameraRows(cameras.filter(row => row.id === id));
    else if (what === 'retry' || what === 'send') void startSend({ cameras: [id] });
    else if (what === 'cancel') void moduleBridge.sendCancel(id);
    else if (what === 'settings') openControllerPanel(host.id);
    else if (what === 'assign') openCameraController(id);
    else if (what === 'free-clash') { const clash = host && lanClashOf(host.id); if (clash) void freeAddress(lanToFree(clash)); }
    else if (what === 'free') { const at = hostOf(show, planCamera(id)), held = at && heldAddress(sendState.failed[id] ?? sendState.failed[at.id] ?? '', at.id); if (held) void freeAddress(held); }
  }
  async function resolveDifference(id, useController) {
    try {
      const { values } = await moduleBridge.observedValues(id);
      if (!values) return;
      const number = planCamera(id)?.number;
      editPlan((useController ? 'Took the controller’s values for camera ' : 'Kept the sheet’s values for camera ') + number, plan => useController ? useControllerValues(plan, id, values) : keepSheetValues(plan, id, values), { undo: true });
    } catch (error) { failureToast('The controller’s values could not be read', { detail: error?.message }); }
  }
  root.addEventListener('click', event => {
    const button = event.target.closest?.('button');
    if (!button || button.disabled) return;
    if (extraPendingKinds.some(kind => kind.click(button))) return;
    const group = pendingGroups.find(row => row.id === button.dataset.group);
    switch (button.dataset.action) {
      case 'send-all-pending': void startSend('all'); break;
      case 'stop-send': void moduleBridge.sendStop(); break;
      case 'send-group': if (group) void startSend({ cameras: [group.id] }); break;
      case 'cancel-change': if (group) editPlan('Cancelled a change to ' + group.title, plan => cancelledChange(plan, group, group.lines.find(row => row.id === button.dataset.change)), { undo: true }); break;
      case 'cancel-group': if (group) editPlan('Cancelled the changes to ' + group.title, plan => cancelledChange(plan, group), { undo: true }); break;
      case 'cancel-all-pending': { const groups = pendingGroups; for (const kind of extraPendingKinds) kind.cancelAll(); editPlan('Changes discarded', plan => groups.reduce((next, row) => cancelledChange(next, row), plan), { undo: true }); break; }
      case 'open-sync': openSyncSteps(button); break;
    }
  });
  async function refreshLive() {
    setButtonBusy(refreshAllButton, true);
    try { const reply = await moduleBridge.refresh(); await restoreCameraChoiceCatalogs(); renderCameras(); if (!reply.failed?.length) toast('All controllers refreshed. The plan was not changed.'); else toast(listWords(reply.failed.map(controllerName)) + ' did not respond'); }
    catch (error) { failureToast('The controllers could not be read', { detail: error?.message }); }
    finally { setButtonBusy(refreshAllButton, false); }
  }
  const requestRefreshAll = () => void refreshLive();

  const cameraSheets = new Map();
  const cameraAddresses = new Map();
  let spreadsheetUnavailable = false;
  const cameraAddress = cell => ({ rowId: cell.dataset.hubbleRow, columnId: cell.dataset.hubbleColumn });
  const cameraCellSelector = '[data-hubble-row][data-hubble-column]';
  const activeCameraCell = cameraCellSelector + '[data-hubble-spreadsheet-active="true"]';
  const cameraCellKey = ({ rowId, columnId }) => JSON.stringify([rowId, columnId]);
  const seriesFields = ['number', 'name', 'ip'];
  // A value a camera's cell would not take (text that is not one of its choices, not TRUE or FALSE) stays in that cell
  // as typed, red, with why under it, until it is typed again or the cell changes another way. No toast (the owner's
  // rule, Dec 14, 2026; until then "1 choice is unavailable for the destination" said it, for no cell in particular).
  // `over` is what the cell showed when it was refused, taken the first time the sheet asks for it after the edit.
  const cameraRefused = new Map();
  const cameraRefusedKey = (cameraId, columnId) => cameraId + ':' + columnId;
  function refuseCameraCell(cameraId, columnId, text, reason) { cameraRefused.set(cameraRefusedKey(cameraId, columnId), { text: String(text ?? ''), reason }); }
  const notAChoice = text => '“' + String(text).trim() + '” isn’t one of this cell’s choices. Pick one from its list.';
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
      else if (typed && field === 'ip') { const holder = addressHolder(show, typed, { camera: camera.id, controller: '' }); if (holder) state.invalid = typed + ' is already assigned to ' + holder; }
    }
    // Two cameras on one USB port of one RIO.
    if (field === 'usb' && camera.usb && !/automatic/i.test(camera.usb)) {
      const host = planCamera(camera.id) && hostOf(show, planCamera(camera.id)), same = host ? camerasOn(show, host.id).filter(row => row.settings.model === 'Alpha-USB' && row.settings.usb === camera.usb) : [];
      if (same.length > 1) state.invalid = 'Cameras ' + listWords(same.map(row => row.number)) + ' are both on ' + camera.usb + ' of ' + spokenName(show, host);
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

  function reviewCameraDeletion(camera) { if (camera && !camera.deleting) deleteCameraRows([camera]); }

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
    // The sheets drawn anew get their kept grid and toolbar back first. A refresh of a sheet still in place puts the
    // page's controls back where the markup asks (placeControls), so done first it would move a controller's Layout
    // into the new toolbar that its kept one is about to replace (Configuration shows both, ui-configuration.js).
    for (const [table, sheet] of [...cameraSheets].sort(([a], [b]) => Number(a.isConnected) - Number(b.isConnected))) {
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
      root: table, viewport: sheet.viewport, sheet: sheetZoomName(deviceId), zoomControl: sheet.strip?.querySelector('[data-sheet-zoom]') ?? viewBody.querySelector('[data-sheet-zoom="' + CSS.escape(deviceId) + '"]') ?? undefined,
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
      // A sheet put away while another is drawn has no toolbar to write on until it is back.
      if (!table.isConnected) return;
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
      const key = camera && cameraRefusedKey(camera.id, logicalEdits([address])[0].columnId), refused = key && cameraRefused.get(key);
      if (refused) {
        refused.over ??= String(shown.value ?? '');
        if (refused.over === String(shown.value ?? '')) return { ...shown, ...state, value: refused.text, invalid: refused.reason };
        cameraRefused.delete(key);
      }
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
      const value = irisSwapCell(camera, field) ? irisSwapValue(camera) : field === 'port' ? cameraPort(camera) : String(camera[field] ?? (field === 'usb' ? 'USB · Automatic' : ''));
      if (camera.deleting || importedCamera(camera)) return { value, readOnly: true };
      if (!control.hasAttribute('data-camera-choice')) return { value, ...(field === 'ip' ? cellProblem(camera, 'ip') : {}) };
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
        onError(error) { sheetProblem(error, sheetHitProblem(cameraSheetName(deviceId))); },
      });
    } catch (error) {
      if (table.isConnected && !spreadsheetUnavailable) {
        spreadsheetUnavailable = true;
        sheetProblem(error, sheetNotSetUp(cameraSheetName(deviceId)));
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
    // The rows can have been drawn again while the controls were loading, so the cells are taken as they are now.
    sheet.refresh(true);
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
      menuReady ??= createSpreadsheetContextMenu({ root: table, onError: error => sheetProblem(error, 'That menu item hit a problem. Close the Cyanview page and open it again.') })
        .then(menu => {
          if (listeners.signal.aborted) { menu.dispose(); return; }
          sheet.menu = menu;
          return menu;
        }).catch(error => {
          if (!listeners.signal.aborted) sheetProblem(error, 'The right-click menu could not be set up. Close the Cyanview page and open it again.');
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
      // ⌘D fills the selection down from its first row, as the fill handle does when it is dragged.
      if (event.target === table && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'd') {
        event.preventDefault(); event.stopPropagation();
        const first = new Map(), edits = [];
        for (const cell of table.querySelectorAll('td[data-hubble-spreadsheet-selected]')) {
          const address = cameraAddress(cell), key = cameraSheetView(deviceId) === 'columns' ? address.rowId : address.columnId, shown = getCell(address);
          if (!first.has(key)) { if (shown) first.set(key, shown.value); continue; }
          if (shown && !shown.readOnly && !['cameraEnabled', 'priority'].includes(logicalEdits([address])[0].columnId)) edits.push({ ...address, value: String(first.get(key) ?? '') });
        }
        if (edits.length) applyCameraGridEdits(logicalEdits(edits), cameraById);
        return;
      }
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
    edits = withoutUsedNumbers(edits);
    if (!edits.length) return;
    // A value typed or pasted over a refused one is the operator's next try.
    for (const edit of edits) cameraRefused.delete(cameraRefusedKey(edit.rowId, edit.columnId));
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
    let redraw = false;
    for (const { rowId, columnId, value } of [...edits].sort((a, b) => order(a) - order(b))) {
      const camera = cameraById.get(rowId);
      if (!camera || camera.deleting || importedCamera(camera)) continue;
      const axis = lensAxisForUseColumn(columnId);
      if (axis) {
        if (!lensAxisAvailable(camera)) continue;
        const text = value.trim().toUpperCase();
        if (!['', 'TRUE', 'FALSE'].includes(text)) { refuseCameraCell(rowId, columnId, value, 'Use TRUE or FALSE'); continue; }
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
        if (text && !wanted && !['left', 'right'].includes(text)) refuseCameraCell(rowId, columnId, value, notAChoice(value));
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
          if (!choice) { refuseCameraCell(rowId, columnId, value, notAChoice(value)); continue; }
          next = choice.value;
        }
      }
      // The port the model has anyway stays the controller's own.
      if (field === 'port' && !camera.port && next === cameraPort(camera)) next = '';
      if (String(camera[field] ?? '') === next) continue;
      const fields = changed.get(camera) ?? new Set();
      for (const edited of stageCell(camera, field, next, false)) fields.add(edited);
      changed.set(camera, fields);
      redraw ||= field === 'model' || field === 'lens' || cameraSort(editedSheet(camera.device)).field === field;
    }
    if (changed.size) {
      recordCameraDrafts(historyBefore, historyRows);
      if (redraw) renderCameras();
      else {
        for (const [camera, fields] of changed) {
          for (const field of fields) {
            for (const control of root.querySelectorAll('table[data-camera-device] [data-row="' + CSS.escape(camera.id) + '"][data-field="' + field + '"]')) {
              if (control.hasAttribute('data-camera-choice')) control.outerHTML = cameraChoiceCell(camera, field, control.hasAttribute('data-cv-off'));
              else if (!control.hasAttribute('data-cv-off')) { control.innerHTML = sheetText(field === 'password' && camera.password ? '••••' : field === 'port' ? cameraPort(camera) : camera[field]); if (field === 'port') control.classList.toggle('hc-route-none', !camera.port); }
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

  // ── The Cameras sheet: where each camera is, its LAN IP and its REMI circles ──
  // What a cell says is worked out from the plan (page/rows.ts). What is typed, picked, pasted or filled in one is an edit.
  const MASTER_SOURCE = 'master-rcp';
  const configurationParts = { cameras: true, devices: true };
  let devicesPartHeight = null, remiByController = false, unassignedOnly = false;
  const tabStrip = (label, start, end = '') => '<div class="cv-strip hc-toolbar" data-hubble-strip="toolbar" role="toolbar" aria-label="' + label + '"><div data-hubble-group data-strip="start">' + start + '</div><div data-hubble-group data-strip="commands"></div><span data-hubble-spacer></span><div data-hubble-group data-strip="view">' + end + '</div></div>';
  (function createCameraTabs() {
    const configTab = root.querySelector('#hc-tab-cameras');
    configTab.dataset.tab = 'setup'; configTab.setAttribute('aria-controls', 'hc-setup');
    const panel = document.createElement('section');
    Object.assign(panel, { id: 'hc-setup', className: 'hc-panel cv-tab', hidden: true });
    panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', 'hc-tab-cameras');
    panel.innerHTML = tabStrip('Configuration tools', cameraCountControl(cameraSetupSheet)) + '<div class="hc-assignment-body cv-work cv-sheet-work" data-pending-host="setup"><div class="hc-controller-list cv-sheet-fill"><section class="hc-controller cv-sheet-fill" data-role="setup-group"><div class="cv-sheet-fill" data-role="setup-sheet"></div></section></div></div>';
    const cameraPanel = root.querySelector('#hc-cameras');
    cameraPanel.before(panel); cameraPanel.setAttribute('aria-labelledby', 'hc-tab-cameras');
    $('cameras-strip').outerHTML = tabStrip('Cameras by controller tools', '<button type="button" data-hubble-button="quiet" data-hubble-key="toggle-all-controllers" data-action="toggle-all-controllers" aria-label="Expand all device spreadsheets">' + icon('chevrons-up-down') + '<span data-role="expand-all-label">Expand all</span></button>');
  })();
  function remiColumnReceivers() { return remiReceivers(show).map(row => ({ id: row.id, name: showName(show, row), here: !!row.serial })); }
  function assignmentRows() { return cameras; }
  const matrixRows = () => cameras;
  function sheetCameras(id) {
    if (id === cameraSetupSheet) { const none = unassignedOnly ? new Set(needsController(show).map(row => row.id)) : null; return none?.size ? cameras.filter(row => none.has(row.id)) : cameras; }
    return id === allCamerasSheet ? [] : cameras.filter(row => row.device === id);
  }
  const removalStaged = () => false;
  function routeChanged(row, field) { return !!row.marks?.has(field); }
  /** The port a row shows: the one typed, or the one its controller has or will load with the model. */
  const cameraPort = row => portText({ settings: { model: row.model, port: row.port }, confirmed: planCamera(row.id)?.confirmed ?? null }).text;
  /** A controller's own web page, from beside its name. It never takes the keyboard, so the cell keeps it. */
  function controllerOpener(row) {
    const address = row?.serial ? openableAddress(hubbleAddress(row)) : '';
    return address ? '<button type="button" class="hc-controller-open" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="open-controller:' + esc(row.id) + '" tabindex="-1" data-action="open-device-page" data-address="' + esc(address) + '" aria-label="' + esc('Open ' + spokenName(show, row) + ' at ' + address + ' in Safari') + '" data-hubble-tip="' + esc('Open ' + spokenName(show, row) + '’s page in Safari') + '">' + icon('external-link') + '</button>' : '';
  }
  /** The LAN IP's own web page, from beside it, once its controller has it. It never takes the keyboard, so the cell keeps it. */
  function lanOpener(row, text) {
    const host = row ? hostOf(show, row) : null, address = host?.serial && host.confirmed?.lans.some(lan => ipOf(lan.address) === text) ? openableAddress(text) : '';
    return address ? '<button type="button" class="hc-controller-open" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="open-lan-ip:' + esc(row.id) + '" tabindex="-1" data-action="open-device-page" data-address="' + esc(address) + '" aria-label="' + esc('Open ' + spokenName(show, host) + ' at ' + address + ' in Safari') + '" data-hubble-tip="' + esc('Open ' + address + ' in Safari') + '">' + icon('external-link') + '</button>' : '';
  }
  /** Whether a controller of the sheet answers: the dot Hubble's lists draw, beside its name. Nothing for one not assigned yet. */
  function controllerDot(row) {
    if (!row?.serial) return '';
    const status = statusOf(device(row.id)?.online);
    return '<span class="cv-cell-dot" data-cv-dot="' + esc(row.id) + '" data-tone="' + status.tone + '" role="img" aria-label="' + status.text + '" data-hubble-tip="' + status.text + '"></span>';
  }
  /** The dots in the REMI lane's headings, which aren't drawn again when a controller comes or goes. */
  function paintControllerDots() {
    for (const dot of root.querySelectorAll('th [data-cv-dot]')) { const status = statusOf(device(dot.dataset.cvDot)?.online); if (dot.dataset.tone !== status.tone) { dot.dataset.tone = status.tone; dot.setAttribute('aria-label', status.text); dot.dataset.hubbleTip = status.text; } }
  }
  /** Online, Offline or Not checked, for a controller in a list to pick from. */
  const onlineText = id => connectionText(device(id)?.online);
  /** Whether a controller answers, as Hubble's lists and menus draw it: a green dot, or a red one with its word. */
  const statusOf = online => online == null ? { tone: 'off', text: 'Not checked' } : online ? { tone: 'healthy', text: 'Online' } : { tone: 'failure', text: 'Offline' };
  function cellWords(row, field) {
    const camera = planCamera(row.id);
    if (!camera) return { text: '' };
    if (field === 'sourceType') return { text: typeLabels[camera.type] || 'Not set', none: !camera.type };
    return field === 'source' ? controllerText(show, camera) : lanText(show, camera);
  }
  function assignmentCell(row, field) {
    const camera = planCamera(row.id);
    if (!camera) return '';
    if (field === 'remiMaster' || field.startsWith('remi:')) {
      const cell = remiCell(show, camera, field === 'remiMaster' ? 'master' : field.slice(5)), tip = cell.tip ? ' data-hubble-tip="' + esc(cell.tip) + '"' : '';
      return cell.source ? '<span class="hc-route-text hc-route-none"' + tip + '>Source</span>' : '<span data-hubble-boolean data-field="' + esc(field) + '" data-row="' + esc(row.id) + '"' + tip + '></span>';
    }
    const words = cellWords(row, field), tip = words.tip ? ' data-hubble-tip="' + esc(words.tip) + '"' : '', note = words.note ? ' <small class="hc-cell-note">' + esc(words.note) + '</small>' : '';
    if (field === 'lan') return '<span class="cv-cell-value hc-mono' + (words.locked || words.planned ? ' hc-route-none' : '') + '" data-row="' + esc(row.id) + '" data-field="lan"' + (words.locked ? ' data-cv-off' : '') + tip + '>' + sheetText(words.text) + note + '</span>' + (words.invalid || words.planned ? '' : lanOpener(camera, words.text));
    return '<span class="cv-cell-value hc-choice-cell' + (words.none ? ' hc-route-none' : '') + (words.ask ? ' hc-choice-ask' : '') + '" data-row="' + esc(row.id) + '" data-field="' + field + '" data-camera-choice' + tip + '>' + (words.ask ? '<button type="button" tabindex="-1" data-hubble-own="What an empty Controller cell asks for, in the height of its row" data-action="camera-controller" data-camera-id="' + esc(row.id) + '">' + icon('plus') + esc(words.text) + '</button>' : (field === 'source' ? controllerDot(hostOf(show, camera)) : '') + esc(words.text)) + note + '</span>' + (field === 'source' ? controllerOpener(hostOf(show, camera)) : '');
  }
  const typeChoices = [{ value: 'RIO', label: 'RIO' }, { value: 'RCP', label: 'RCP' }, { value: 'Master', label: 'Master' }, { value: 'None', label: 'Not set' }];
  const foundControllers = () => results.filter(row => /^CY-(RIO|RCP|GATEWAY|GWY)-/i.test(row.serial ?? '') && !show.controllers.some(item => item.serial.toUpperCase() === String(row.serial).toUpperCase()));
  function assignmentSheetCell(row, field) {
    const camera = planCamera(row.id);
    if (!camera) return null;
    if (field === 'remiMaster' || field.startsWith('remi:')) { const cell = remiCell(show, camera, field === 'remiMaster' ? 'master' : field.slice(5)); return cell.source ? { value: 'Source', readOnly: true } : { kind: 'boolean', value: cell.on ? 'TRUE' : 'FALSE' }; }
    if (field === 'sourceType') return { value: camera.type || 'None', choices: typeChoices };
    const words = cellWords(row, field);
    if (field === 'lan') return words.locked ? { value: words.text, readOnly: true } : { value: words.text, ...(words.invalid ? { invalid: words.invalid } : words.text && offCameraNetwork(words.text) ? { attention: offCameraNetwork(words.text) } : {}) };
    return { value: words.ask ? '' : words.text, ...cellProblem(row, 'source'), choices: planControllerChoices(show, camera).map(({ controller, ...choice }) => controller ? { ...choice, status: statusOf(device(controller)?.online) } : choice) };
  }
  const assignmentSortValue = (row, field) => { const words = field === 'remiMaster' || field.startsWith('remi:') ? { text: '' } : cellWords(row, field); return words.ask ? '' : words.text; };

  /** What a pasted or typed word means in the Controller cell: one of its choices, a serial's numbers, or a whole serial. */
  function controllerTyped(camera, value) {
    const text = value.trim(), choices = planControllerChoices(show, camera, foundControllers()), lower = text.toLowerCase();
    if (!text || lower === 'none') return 'remove';
    if (choices.some(row => row.value === text)) return text;
    const bare = lower.replace(/^cy-/, '').replace(/^(rio|rcp|gateway)[ -]/, ''), named = show.controllers.find(row => [row.serial, spokenName(show, row), showName(show, row)].some(word => word && word.toLowerCase() === lower) || row.serial && row.serial.toLowerCase().endsWith('-' + bare));
    if (named) return 'assign:' + named.id;
    const found = foundControllers().find(row => String(row.serial).toLowerCase().endsWith('-' + bare));
    if (found) return 'found:' + found.id;
    return /^\d{1,3}[-.]\d{1,3}$/.test(bare) || ipv4(text) ? 'look:' + text : null;
  }
  function assignmentEdit(plan, camera, field, value) {
    const text = String(value ?? '').trim();
    if (field === 'remiMaster' || field.startsWith('remi:')) {
      const on = /^(true|1|yes|on)$/i.test(text);
      if (remiCell(plan, camera, field === 'remiMaster' ? 'master' : field.slice(5)).source) return plan;
      return setCopy(plan, camera.id, field === 'remiMaster' ? 'master' : field.slice(5), on);
    }
    if (field === 'sourceType') {
      const type = { rio: 'RIO', rcp: 'RCP', master: 'Master', 'master rcp': 'Master', '': '', none: '', 'not set': '' }[text.toLowerCase()];
      if (type === undefined) throw new EditRefused('Choose RIO, RCP, Master or Not set');
      return setType(plan, camera.id, type);
    }
    if (field === 'lan') {
      const address = text.split('/')[0];
      if (address && !ipv4(address)) throw new EditRefused('Enter an address such as 10.20.101.101');
      const holder = address && addressHolder(plan, address, { camera: camera.id, controller: hostOf(plan, camera)?.id });
      if (holder) throw new EditRefused(address + ' is already assigned to ' + holder);
      return setCameraLan(plan, camera.id, address && (text.includes('/') ? text : address));
    }
    const choice = controllerTyped(camera, text);
    if (choice === null) throw new EditRefused('“' + text + '” isn’t a controller. Pick one from the list, or type a serial such as 32-19');
    const [kind, id] = [choice.slice(0, choice.indexOf(':') < 0 ? undefined : choice.indexOf(':')), choice.slice(choice.indexOf(':') + 1)];
    if (kind === 'remove') return hostOf(plan, camera) || camera.shareWith ? unassignCamera(plan, camera.id) : plan;
    if (kind === 'assign') return assignCamera(plan, camera.id, id);
    if (kind === 'swap') return swapControllers(plan, hostOf(plan, camera).id, id);
    if (kind === 'share') return shareController(plan, camera.id, id);
    return plan;
  }
  /** A change of type, controller, LAN IP or REMI in words, for History and for the message that has its Undo. */
  function routeWords(field, ids, next) {
    if (ids.length !== 1) { const word = historyWords(ids, { sourceType: 'Type of', source: 'Controller of', lan: 'LAN IP of' }[field] ?? 'REMI of').replace(/^(.*) of (\d+ cameras)$/, '$2: $1 changed'); return { history: word, toast: field === 'sourceType' || field === 'source' ? word : '' }; }
    const was = planCamera(ids[0]), now = next.cameras.find(row => row.id === ids[0]), name = 'Camera ' + now.number, host = hostOf(next, now), before = hostOf(show, was), say = row => row.kind === 'RIO' ? spokenName(next, row) : row.id === next.master.id ? 'Master' : showName(next, row);
    if (field === 'sourceType') {
      const type = now.type || 'not set', active = now.confirmed && !host && planController(now.confirmed.controller);
      return { history: name + ' type set to ' + type, toast: name + (now.type === 'Master' ? ' assigned to Master.' : now.type ? ' type set to ' + type + '.' + (active ? ' Remains active on ' + say(active) + ' until ' + (now.type === 'RIO' ? 'a RIO' : 'an RCP') + ' is assigned.' : now.type === 'RCP' && !host ? ' Select an RCP.' : '') : ' type cleared.') };
    }
    if (field === 'source') {
      const others = host?.kind === 'RIO' ? camerasOn(next, host.id).filter(row => row.id !== now.id) : [], text = host ? name + ' assigned to ' + say(host) + (others.length ? ', shared with ' + camerasWord(others) : '') : now.shareWith ? name + ' will share the RIO assigned to camera ' + next.cameras.find(row => row.id === now.shareWith)?.number : before ? say(before) + ' removed from camera ' + now.number : name + ' has no controller';
      return { history: text, toast: text + '.' };
    }
    if (field === 'lan') return { history: name + ': RIO LAN IP set to ' + (lanText(next, now).text || 'Defaults') };
    const to = field === 'remiMaster' ? 'the Master' : controllerName(field.slice(5)), on = remiCell(next, now, field === 'remiMaster' ? 'master' : field.slice(5)).on;
    return { history: name + (on ? ' added to ' : ' removed from ') + to };
  }
  function editCameraRoutes(edits) {
    // The Controller cell can ask for a controller that isn't in Devices yet, which takes a moment.
    const asking = edits.length === 1 && edits[0].columnId === 'source' ? controllerTyped(planCamera(edits[0].rowId) ?? { type: '' }, String(edits[0].value ?? '')) : '';
    if (asking === 'add') { renderCameras(); openCameraController(edits[0].rowId); return; }
    if (asking?.startsWith('swap:')) { const own = hostOf(show, planCamera(edits[0].rowId)); renderCameras(); if (own) void askSwap(own.id, asking.slice(5)); return; }
    if (asking?.startsWith('take:')) { renderCameras(); void askTake(edits[0].rowId, asking.slice(5)); return; }
    if (asking?.startsWith('settings:')) { renderCameras(); openControllerPanel(asking.slice(9)); return; }
    if (asking?.startsWith('found:')) { const found = results.find(row => row.id === asking.slice(6)); if (found) void addFoundController(found, { camera: edits[0].rowId }); return; }
    if (asking?.startsWith('look:')) { void lookUpController(asking.slice(5), edits[0].rowId); return; }
    const order = { sourceType: 0, source: 1, lan: 2, remiMaster: 3 };
    let next = show; const touched = new Set();
    for (const { rowId, columnId, value } of [...edits].sort((a, b) => (order[a.columnId] ?? 4) - (order[b.columnId] ?? 4))) {
      const camera = next.cameras.find(row => row.id === rowId);
      if (!camera) continue;
      try { next = assignmentEdit(next, camera, columnId, value); touched.add(rowId); }
      catch (error) { if (!(error instanceof EditRefused)) throw error; refuseCameraCell(rowId, columnId, value, error.message); }
    }
    const field = edits[0]?.columnId, ids = [...touched];
    if (!samePlans(next, show)) { const words = routeWords(field, ids, next); editPlan(words.history, () => next); if (words.toast) toastWithUndo(words.toast); }
    else { renderCameras(); }
  }

  // ── A camera's state: what its controller says of the camera itself ──
  function cameraStateCell(row) {
    const camera = planCamera(row.id), host = camera && hostOf(show, camera), recording = cameraControlState.cameras?.[row.id]?.recording === 'recording';
    const [text, tone] = recording ? ['Recording', 'failure'] : !host?.serial || !camera.confirmed ? ['–', 'off'] : device(host.id)?.online === false ? ['Unknown', 'off'] : row.online ? ['Online', 'healthy'] : row.online === false ? ['Offline', 'off'] : ['Not checked', 'off'];
    return '<span class="hc-status" data-hubble-status data-tone="' + tone + '">' + text + '</span>';
  }

  // ── Deleting a camera, and its right-click menu ──
  function stageRemoval(rows, on) { if (on) { const ids = new Set(rows.map(row => row.id)); cameras = cameras.filter(row => !ids.has(row.id)); renderCameras(); remember(); } }
  async function deleteCameraRows(rows) {
    if (!rows.length) return;
    const one = rows.length === 1 ? planCamera(rows[0].id) : null, name = one ? 'camera ' + one.number : countOf(rows.length, 'camera');
    const there = rows.map(row => planCamera(row.id)).filter(camera => camera?.confirmed), hosts = [...new Set(there.map(camera => camera.confirmed.controller))].map(planController).filter(Boolean), off = hosts.filter(host => device(host.id)?.online === false);
    const spare = hosts.filter(host => host.kind === 'RIO' && camerasOn(show, host.id).every(camera => rows.some(row => row.id === camera.id)));
    const it = rows.length === 1 ? 'It' : 'They', words = [!there.length ? it + (rows.length === 1 ? ' is' : ' are') + ' not configured on any controller.' : off.length ? it + (rows.length === 1 ? ' is' : ' are') + ' removed from the sheet now. ' + listWords(off.map(host => spokenName(show, host))) + (off.length === 1 ? ' is offline and will be updated when it is online.' : ' are offline and will be updated when they are online.') : it + ' will be deleted from ' + listWords(hosts.map(host => spokenName(show, host))) + ' and the RCPs on Send all.', spare.length ? listWords(spare.map(host => spokenName(show, host))) + (spare.length === 1 ? ' becomes a spare.' : ' become spares.') : ''];
    if (!await askFirst({ title: 'Delete ' + name + '?', message: words.filter(Boolean).join(' '), confirmLabel: 'Delete ' + name, danger: true })) return;
    editPlan(historyWords(rows.map(row => row.id), 'Deleted'), plan => rows.reduce((next, row) => deletePlanCamera(next, row.id), plan), { undo: true });
  }
  /** The bin at the end of a camera's name, which shows as the pointer is over the row. */
  function rowBin(row) { return '<button type="button" class="cv-row-bin" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="delete-camera-row:' + esc(row.id) + '" tabindex="-1" data-action="delete-camera-row" data-clear-row="' + esc(row.id) + '" aria-label="Delete camera ' + esc(row.number) + '"' + (row.jobs ? ' disabled' : '') + '>' + icon('trash-2') + '</button>'; }
  function removeCell(row, column) {
    const number = esc(row.number), id = esc(row.id);
    return '<td class="hc-camera-frozen hc-row-remove"' + frozenMark(column) + '><button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="delete-camera-row:' + id + '" type="button" class="hc-row-remove-button" data-action="delete-camera-row" data-clear-row="' + id + '" aria-label="Delete camera ' + number + '" data-hubble-tip="Delete camera ' + number + '"' + (row.jobs ? ' disabled' : '') + '>' + icon('trash-2') + '</button></td>';
  }
  function cameraMenuItems(row) {
    const camera = planCamera(row.id), host = camera && hostOf(show, camera), items = [];
    if (cameraNotSent(show, camera)) items.push({ id: 'send-camera', label: 'Send camera ' + row.number, run: () => void startSend({ cameras: [row.id] }) });
    if (host?.serial) items.push({ id: 'open-page', label: 'Open ' + spokenName(show, host) + '’s web page', run: () => openDevicePage(hubbleAddress(host)) }, { id: 'remove-controller', label: 'Remove from ' + (host.kind === 'RIO' ? spokenName(show, host) : showName(show, host)), run: () => editPlan('Removed camera ' + row.number + ' from ' + spokenName(show, host), plan => unassignCamera(plan, row.id), { undo: true }) });
    if (host?.kind === 'RIO') items.push({ id: 'clear-controller', label: 'Clear ' + spokenName(show, host) + '…', run: () => void askClearController(host.id) });
    items.push({ id: 'refresh-camera', label: 'Refresh camera', disabled: !row.elementKey || !!row.jobs || cameraEnabledSent.has(row.id) || !!cameraEnabledJob(row), run: () => runCameraEnabled(row, 'refresh') });
    items.push({ id: 'delete-camera', label: 'Delete camera', icon: 'delete', danger: true, disabled: !!row.jobs, run: () => void deleteCameraRows([row]) });
    return items;
  }
  root.addEventListener('click', event => {
    const button = event.target.closest?.('button[data-action="delete-camera-row"]'), row = button && !button.disabled && cameras.find(item => item.id === button.dataset.clearRow);
    if (row) void deleteCameraRows([row]);
  });

  // ── Drawing the sheet ──
  function drawVirtualSheet(sheetId) {
    const host = $('setup-sheet'), left = host.querySelector('.hc-scroll')?.scrollLeft || 0, rows = sheetCameras(sheetId), tools = host.closest('.hc-panel').querySelector('[data-strip="view"]');
    if (!tools.querySelector('[data-camera-selection]')) tools.insertAdjacentHTML('afterbegin', cameraSelectionStrip(sheetId));
    const empty = planLoaded && !cameras.length;
    if (empty) { host.innerHTML = '<div class="cv-empty"><b>No cameras yet</b><span>Add the cameras for this production. Numbers, names and IPs are filled in from Defaults.</span><div><button type="button" data-hubble-button="other" data-hubble-key="add-first" data-action="add-first">' + icon('plus') + 'Add cameras…</button><button type="button" data-hubble-button="quiet" data-hubble-key="discover-empty" data-action="add-controller">Discover controllers</button></div></div>'; return; }
    const kept = host.querySelector(':scope > .hc-sheet > .hc-scroll > table[data-camera-device="' + sheetId + '"]');
    if (kept) kept.innerHTML = cameraGrid(rows, sheetId);
    else host.innerHTML = '<div class="hc-sheet cv-sheet-fill"><div class="hc-scroll" data-hubble-sheet-scroll><table class="hc-grid" role="grid" data-hubble-sheet data-camera-device="' + sheetId + '" aria-label="Cameras">' + cameraGrid(rows, sheetId) + '</table></div></div>';
    const scroll = host.querySelector('.hc-scroll');
    if (scroll && scroll.scrollLeft !== left) scroll.scrollLeft = left;
  }
  const renderControllerSheets = renderCameras;
  renderCameras = function() {
    const current = virtualSheet(tab);
    if (!current) { $('setup-sheet').innerHTML = ''; delete $('setup-group').dataset.controller; renderControllerSheets(); return; }
    $('setup-group').dataset.controller = current;
    const focus = cameraSheetFocus();
    if (remiByController) renderControllerSheets(); else $('controllers').innerHTML = '';
    drawVirtualSheet(current);
    paintSync(); syncSummary(); icons(); refreshCameraSheets(focus); paintSending();
  };
  const showTab = setTab;
  setTab = function(next, save = true) {
    const crossing = virtualSheet(tab) !== virtualSheet(next);
    showTab(next, false);
    if (next === 'cameras') setAttr(root.querySelector('#hc-tab-cameras'), 'aria-selected', 'true');
    if (crossing) renderCameras();
    paintPendingSends(); paintSidePanel();
    if (save) remember();
  };
  const ignoredControllers = new Set(), notOursControllers = new Set();
  const saveRemiView = () => ({ byController: remiByController, parts: { ...configurationParts }, ...(devicesPartHeight === null ? {} : { devicesHeight: devicesPartHeight }), devices: saveDeviceSheet(), ignored: [...ignoredControllers].slice(0, 256), notOurs: [...notOursControllers].slice(0, 256) });
  function restoreRemiView(data) {
    const view = data.remiView;
    restoreDeviceSheet(view?.devices); remiByController = view?.byController === true;
    for (const part of Object.keys(configurationParts)) configurationParts[part] = view?.parts?.[part] !== false;
    devicesPartHeight = typeof view?.devicesHeight === 'number' && Number.isFinite(view.devicesHeight) && view.devicesHeight > 0 ? Math.round(view.devicesHeight) : null;
    for (const [kept, saved] of [[ignoredControllers, view?.ignored], [notOursControllers, view?.notOurs]]) { kept.clear(); for (const serial of Array.isArray(saved) ? saved : []) if (typeof serial === 'string' && serial && serial.length <= 160) kept.add(serial); }
    if (data.tab !== 'cameras' && data.tab !== 'setup' && ['devices', 'assignment', 'discovery'].includes(data.tab)) data.tab = 'setup';
  }
  const saveRemiDrafts = () => [], restoreRemiDrafts = () => {};
  const syncBeforeCells = syncSummary;
  syncSummary = function() { syncBeforeCells(); setTabCount(root.querySelector('#hc-tab-cameras'), cameras.length); schedulePendingSends(); };

  // ── The REMI lane's headings: the Master, each RCP, and + RCP ──
  function remiHeading(column) {
    if (column.id === 'remiMaster') return '<span class="cv-remi-name">' + controllerDot(planController(show.master.id)) + 'Master</span>';
    const row = planController(column.id.slice(5)), tip = row?.serial ? spokenName(show, row) + ' · ' + shortSerial(row.serial) : column.label + ': controller not assigned';
    return '<button type="button" class="hc-remi-heading' + (row?.serial ? '' : ' hc-needs') + '" data-hubble-own="A column’s heading that opens a menu" data-hubble-key="remi-heading:' + esc(column.id) + '" data-action="remi-heading" data-column-id="' + esc(column.id) + '" aria-haspopup="menu" data-hubble-tip="' + esc(tip) + '">' + controllerDot(row) + esc(column.label) + '</button>';
  }
  /** The show's Master, in the REMI lane's header. */
  function masterPicker() {
    const row = planController(show.master.id);
    return '<button type="button" class="cv-master-pick" data-hubble-own="A list in a lane’s header, at the height of the header’s other pieces" data-hubble-key="master" data-action="pick-master" aria-haspopup="menu"><span>' + (row ? 'Master: ' + esc(showName(show, row)) : 'Select Master') + '</span><i aria-hidden="true"></i></button>';
  }
  function openMasterMenu(button) {
    const items = show.controllers.filter(row => row.kind !== 'RIO' && !row.spare).sort((a, b) => Number(b.id === show.master.id) - Number(a.id === show.master.id) || showName(show, a).localeCompare(showName(show, b), undefined, { numeric: true })).map(row => ({ id: 'master:' + row.id, label: showName(show, row), group: 'master', ...(row.serial ? { status: statusOf(device(row.id)?.online) } : {}), note: !row.serial ? 'not assigned' : row.id === show.master.id ? 'current' : shortSerial(row.serial), run: () => void askMaster(row.id) }));
    if (show.master.id) items.push({ id: 'none', label: 'No Master', group: 'more', run: () => void askMaster('') });
    else if (!items.length) items.push({ id: 'find', label: 'Add a controller…', group: 'more', run: () => openAddController() });
    popMenu(button, 'Master', items, { master: 'Master' });
  }
  function openRemiMenu(button) {
    const row = planController(button.dataset.columnId.slice(5)), name = row && showName(show, row), items = [];
    if (!row) return;
    if (!row.serial) {
      for (const found of foundControllers().filter(item => /^CY-RCP-/i.test(item.serial))) items.push({ id: 'found:' + found.id, label: 'Assign RCP ' + shortSerial(found.serial), note: 'found', group: 'assign', run: () => void openAssign({ found }, 'r:' + row.id) });
      items.push({ id: 'assign', label: 'Assign a controller…', group: 'assign', run: () => openAddController('', row.id) });
    }
    const copies = (on, label) => editPlan(label, plan => plan.cameras.reduce((next, camera) => remiCell(next, camera, row.id).source || on && remiCell(next, camera, row.id).locked ? next : setCopy(next, camera.id, row.id, on), plan), { undo: true });
    items.push({ id: 'all', label: 'Add all cameras to ' + name, group: 'cameras', run: () => copies(true, 'All cameras added to ' + name) }, { id: 'no-cameras', label: 'Remove all cameras from ' + name, group: 'cameras', run: () => copies(false, 'All cameras removed from ' + name) });
    if (row.serial) items.push({ id: 'settings', label: 'Settings for ' + name + '…', group: 'row', run: () => openControllerPanel(row.id) });
    else items.push({ id: 'remove', label: 'Remove ' + name, danger: true, group: 'row', run: () => void askRemoveController(row.id) });
    popMenu(button, name, items);
  }
  function addPlannedRcp() { let name = ''; editPlan('Added an RCP', plan => { const id = 'rcp-' + crypto.randomUUID().slice(0, 8), next = addRcp(plan, id); name = showName(next, next.controllers.find(row => row.id === id)); return next; }, {}); if (name) toastWithUndo(name + ' added. Controller not assigned.'); }
  async function askMaster(id) {
    if (id === show.master.id) return;
    const old = planController(show.master.id), next = planController(id), moving = show.cameras.filter(camera => camera.master && camera.confirmed).length, on = old ? camerasOn(show, old.id) : [];
    const stay = old && on.length ? (on.length === 1 ? 'Camera ' + on[0].number + ' remains' : 'Cameras ' + listWords(on.map(camera => camera.number)) + ' remain') + ' configured on ' + showName(show, old) + (next ? ' and ' + (on.length === 1 ? 'is' : 'are') + ' added to ' + showName(show, next) + ' through REMI. ' : '. ') : '';
    if (old?.serial && (moving || on.length) && !await askFirst({ title: next ? 'Set ' + showName(show, next) + ' as Master?' : 'Use no Master?', message: 'All REMI connections are rebuilt. Camera control on the RCPs is interrupted during the change. ' + stay + (next ? 'Button Matrix keys that reference the Master will control ' + showName(show, next) + '.' : 'Button Matrix keys that reference the Master will control nothing.'), confirmLabel: next ? 'Set as Master' : 'Use no Master' })) return;
    editPlan(next ? showName(show, next) + ' set as Master' : 'No Master', plan => setPlanMaster(plan, id), { undo: true });
  }
  root.addEventListener('click', event => {
    const button = event.target.closest?.('button[data-action]');
    if (button?.dataset.action === 'remi-heading') { event.stopPropagation(); openRemiMenu(button); }
    else if (button?.dataset.action === 'pick-master') { event.stopPropagation(); openMasterMenu(button); }
    else if (button?.dataset.action === 'add-rcp') addPlannedRcp();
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
    const source = copy ? '' : '';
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
    if (copy) return { ...cell, disabledReason: 'Follows ' + '' };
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
      // The camera itself took it. A copy that was missed is the one thing that did not happen, and the card says
      // which, and what to do.
      if (unread.length) failureToast(where + (mode === 'refresh' ? ' was refreshed. ' : ' is switched ' + (mode ? 'on' : 'off') + '. ') + (unread.length === 1 ? 'Its copy on ' + unread[0] + ' was' : 'Its copies on ' + unread.join(', ') + ' were') + ' not reached; press Refresh camera when ' + (unread.length === 1 ? unread[0] + ' is' : 'they are') + ' back.');
      else toast(done + (copies ? ' with ' + copies + (copies === 1 ? ' copy' : ' copies') : ''));
    } catch (error) {
      if (mode !== 'refresh') camera.cameraEnabled = before;
      failureToast(error.message || 'Camera Enabled could not be changed');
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
  // What was chosen for the camera here comes before what it reports (asked Dec 14, 2026: "we should be able to set up
  // priority before the cameras are online or not. That shouldn't wait for the RCP"): the choice is kept on the camera's
  // row (`priority`), saved with the plan, and the camera is put that way when its controller connects (the control
  // service's applyWantedPriority). A camera nothing was chosen for shows what it reports.
  const cameraPriorityWanted = camera => camera.priority === 'camera' || camera.priority === 'post' ? camera.priority : null;
  const cameraPriorityReported = camera => { const reported = cameraControlState.cameras?.[camera.id]?.priority; return reported === 'camera' || reported === 'post' ? reported : null; };
  function cameraPriorityShown(camera) {
    if (cameraPriorityDrafts.has(camera.id)) return cameraPriorityDrafts.get(camera.id);
    return cameraPriorityWanted(camera) ?? cameraPriorityReported(camera);
  }
  // A camera that is not on a controller yet has a priority to choose too: only a REMI copy, which follows its camera,
  // and a camera Hubble did not set up have none.
  const cameraPriorityOwn = camera => !importedCamera(camera) && !camera.deleting && !camera.foreign;
  function cameraPriorityRows(sheetId) {
    return sheetCameras(sheetId).filter(cameraPriorityOwn);
  }
  // The cell holds Hubble's Camera | Post switch (a segmented cell of the page kit's sheet, cameraPrioritySheetCell).
  function cameraPriorityCell(camera) {
    if (!cameraPriorityOwn(camera)) return '<span data-hubble-cell-empty data-hubble-tip="' + esc(importedCamera(camera) ? 'A REMI copy follows the camera it comes from' : 'Hubble did not set up this camera') + '"></span>';
    return '<span data-hubble-cell-control data-hubble-tip="Which has priority: the camera, or its post processor"></span>';
  }
  /** What Hubble draws in the cell: the switch, off while a change to it is on its way. */
  function cameraPrioritySheetCell(camera) {
    if (!cameraPriorityOwn(camera)) return { value: '', readOnly: true };
    // Neither chosen nor reported yet: the switch is there with neither side on, and a press chooses.
    const cell = { kind: 'segmented', value: cameraPriorityShown(camera) ?? '', choices: [{ value: 'camera', label: 'Camera' }, { value: 'post', label: 'Post' }] };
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
      disabled: !rows.length || cameraPriorityBusy > 0, disabledReason: !rows.length ? 'No camera on this sheet has a priority to set' : cameraPriorityBusy ? 'Priority is being changed' : undefined };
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
    const wanted = cameraFirst ? 'camera' : 'post';
    // The choice is the camera's from now on, online or not, and saved. A camera that is reporting its priority is sent
    // it at once; any other gets it when its controller connects, and its cell already shows it.
    const before = new Map(rows.map(camera => [camera.id, camera.priority]));
    // A camera that is here and would not take it keeps what was chosen for it before, so its switch goes back.
    const putBack = ids => { for (const camera of cameras) if (ids.includes(camera.id) && camera.priority === wanted) { if (before.get(camera.id) === undefined) delete camera.priority; else camera.priority = before.get(camera.id); } remember(); };
    for (const camera of rows) camera.priority = wanted;
    remember();
    // Whether a camera is reporting is the control service's to say (this page's reading of it can be a moment old), so
    // every camera that is on a controller is asked for; one that is not here yet answers `later` and keeps the choice.
    rows = rows.filter(camera => !!camera.elementKey);
    if (!rows.length) { paintCameraPriority(); return; }
    if (!moduleBridge || moduleBridge.preview) { paintCameraPriority(); toast('Sample data does not send commands to equipment'); return; }
    for (const camera of rows) cameraPriorityDrafts.set(camera.id, wanted);
    cameraPriorityBusy++;
    paintCameraPriority();
    try {
      const reply = await moduleBridge.cameraPriority(rows.map(camera => ({ cameraId: camera.id, cameraFirst })));
      const results = Array.isArray(reply?.results) ? reply.results : [], failed = results.filter(result => !result.ok && !result.later), later = results.filter(result => !result.ok && result.later).length;
      if (failed.length) putBack(failed.map(result => result.cameraId));
      if (!failed.length && later === rows.length) return;
      const done = rows.length - failed.length - later, what = cameraFirst ? 'Camera has priority' : 'Post has priority';
      const named = id => { const camera = cameras.find(row => row.id === id); return camera ? 'camera ' + camera.number : 'a camera'; };
      (failed.length ? failureToast : toast)((done ? what + ' on ' + (rows.length - later === 1 ? named(results.find(result => result.ok)?.cameraId ?? rows[0].id) : done + (done === 1 ? ' camera' : ' cameras')) : 'Priority not changed') +
        (failed.length ? ' · ' + (failed.length === 1 ? named(failed[0].cameraId) + ': ' + failed[0].message : failed.length + ' not set: ' + [...new Set(failed.map(result => result.message))].slice(0, 2).join(', ')) : ''));
    } catch (error) {
      putBack(rows.map(camera => camera.id));
      failureToast(error.message || 'Priority could not be changed');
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

  // How many cameras a sheet has is a number box. Raising it adds rows at the end, numbered on from
  // the highest camera (the first on a RIO can take the RIO's own number, see ui-defaults.js), and lowering it takes rows off the end. A row that never reached a controller
  // goes at once; one that did is only marked for delete, and waits under Not sent like any delete.
  // Copies made on another controller aren't counted, because they're removed from where they came from.
  const cameraCountLimit = 512;
  function countedCameras(sheetId) {
    return sheetCameras(sheetId).filter(camera => !camera.deleting);
  }
  // The count is Hubble's stepper, in a place its strip keeps for it.
  function cameraCountControl(sheetId) { return controlSlot('camera-count', sheetId, 'hc-count'); }
  controlMounts['camera-count'] = (root, sheetId) => hubbleStepper({ root, label: 'Number of cameras', layout: 'inline',
    getState: () => ({ value: countedCameras(sheetId).length, min: 0, max: Math.max(countedCameras(sheetId).length, cameraCountLimit), step: 1 }),
    onValueChange: value => setCameraCount(sheetId, value) });
  function paintCameraCounts() { placeControls(); }
  function setCameraCount(sheetId, wanted) {
    const own = countedCameras(sheetId), target = Math.max(0, Math.round(wanted));
    if (!Number.isFinite(target) || target === own.length) { paintCameraCounts(); return; }
    if (target > own.length) {
      addCameraRows('', target - own.length, own);
    } else {
      // From the end, so the cameras at the top keep their place.
      let rows = [...own].filter(camera => !camera.jobs).sort((a, b) => (Number(b.number) || 0) - (Number(a.number) || 0)).slice(0, own.length - target);
      // It takes away only cameras that were never sent, and stops at one that is on a controller: that is deleted from its row.
      const stop = rows.findIndex(camera => camera.elementKey);
      if (stop >= 0) { const held = rows[stop]; rows = rows.slice(0, stop); toast('Camera ' + held.number + ' is on ' + controllerName(held.device) + '. Delete it with the bin on its row.'); }
      if (rows.length) stageRemoval(rows, true);
      paintCameraCounts();
    }
  }
  function addCameraRows(deviceId, count, own) {
    const room = cameraCountLimit - cameras.length;
    if (room <= 0) { failureToast('A project holds 512 cameras at most.'); paintCameraCounts(); return; }
    if (count > room) failureToast('Only ' + room + ' more ' + (room === 1 ? 'camera fits' : 'cameras fit') + ': a project holds 512 cameras at most.');
    // A new row starts with no model. It took the model of the last camera until Dec 4, 2026, when the user found new
    // cameras set to an FX3 (Alpha-USB) because camera 9 was one, and asked for that to stop. Choosing its model fills in
    // its name, address and login from Defaults, as it does on any camera whose name and address still follow them.
    const model = 'Choose model…', usb = false;
    const used = new Set((deviceId ? cameras.filter(camera => camera.device === deviceId) : cameras).map(camera => Number(camera.number)).filter(Number.isFinite));
    let next = Math.max(0, ...used) + 1;
    const added = Array.from({ length: Math.min(count, room) }, (_, index) => {
      let taken = next;
      while (used.has(taken)) taken++;
      used.add(taken);
      next = Math.max(next, taken + 1);
      const number = String(taken);
      const row = { id: 'new-camera-' + crypto.randomUUID(), device: deviceId, number, name: 'Camera ' + number, model, ip: '', lens: 'None', lensPort: 'None', online: null, pending: true, result: model === 'Choose model…' ? 'Incomplete' : 'Pending', port: '', login: usb ? '' : 'admin', password: '', isNew: true, dirty: new Set(['number', 'name', 'model', 'ip']), revision: 0, jobs: 0 };
      // Its name, address and login from Defaults.
      applyCameraDefaults(row);
      return row;
    });
    cameras.push(...added);
    if (deviceId) openControllers.add(deviceId);
    // In the plan first: a row's controller and REMI cells are drawn from it.
    remember();
    renderCameras();
  }
  const renderCamerasBeforeCounts = renderCameras;
  renderCameras = function(...args) { const drawn = renderCamerasBeforeCounts(...args); paintCameraCounts(); return drawn; };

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
    // The columns follow the text, after the frame that shows it.
    if (changed) { remember(); setTimeout(() => { renderCameras(); renderDeviceSheet(); }, 0); }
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
      }, error => { textSizeTools.delete(slot); sheetProblem(error, 'The text-size control could not be set up. Close the Cyanview page and open it again.'); });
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
  let defaultsPanel = null, defaultsWork = null;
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
  // One that is on a controller keeps its name and address as it is renumbered: the camera itself still has that address.
  const numberMoves = (camera, field) => field !== 'number' || !planCamera(camera.id)?.confirmed;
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
    if (isLan || (field !== 'model' && field !== 'number') || isLan) return stageCellBeforeDefaults(item, field, value, isLan);
    const nameFollows = numberMoves(item, field) && cameraNameFollows(item), ipFollows = numberMoves(item, field) && cameraIpFollows(item);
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
  // ----- The Defaults tab -----
  // Laid out as Configuration is (redesign, Dec 14, 2026: "make this look more like everything else"): one toolbar, then
  // a part for Devices, Cameras and Feedback, each under its own line with the tools that act on it,
  // each sheet scrolling in a box of its own, with no zoom of its own (the page's text size is the toolbar's). Until then the tab was a form that scrolled as one, with the two
  // tables in it growing as they zoomed: a pinch slid the row out from under the fingers and pushed everything below the
  // table down the page at every step.
  const code = value => '<code class="hc-defaults-code">' + esc(value) + '</code>';
  const wildcardTips = {
    '%number%': 'Puts %number%, the device or camera number, where the cursor is, in the cell or box you are in. In an address, %number% and the digits next to it always make three digits: 10.20.101.1%number% gives RIO 5 the address 10.20.101.105 and RIO 21 the address 10.20.101.121, and 10.20.101.%number% gives RIO 21 10.20.101.21.',
    '%type%': 'Puts %type%, the camera type, where the cursor is in Camera name. A model’s type is its %type% in the list of camera models, or the model’s own name when it has no row.',
  };
  const chip = token => '<button data-hubble-button="quiet" data-hubble-key="insert-wildcard:' + esc(token) + '" type="button" data-action="insert-wildcard" data-insert="' + esc(token) + '" aria-label="Insert ' + esc(token) + '" data-hubble-tip="' + esc(wildcardTips[token] ?? '') + '">' + icon('plus') + esc(token) + '</button>';
  // A box outside the tables is Hubble's field, in the Cameras part's own strip. The tables' cells are Hubble's sheet
  // (ui-defaults-grid.js).
  function defaultsInput(key, value, label, { placeholder = '', mono = true, pattern = false, problem = '', tip = '', disabled = false } = {}) {
    return '<input class="' + (mono ? 'hc-mono' : '') + (problem ? ' hc-defaults-invalid' : '') + '" data-hubble-field data-hubble-key="defaults:' + esc(key) + '" data-defaults-field="' + esc(key) + '"' + (pattern ? ' data-pattern' : '') + ' value="' + esc(value) + '" placeholder="' + esc(placeholder) + '" aria-label="' + esc(label) + '"' +
      (problem ? ' aria-invalid="true"' : '') + (problem || tip ? ' data-hubble-tip="' + esc(problem || tip) + '"' : '') + (tip ? ' data-defaults-tip="' + esc(tip) + '"' : '') + (disabled ? ' disabled' : '') + ' maxlength="160" spellcheck="false" autocomplete="off">';
  }
  // A model row's Camera model is a choice of Hubble's sheet: every model, less those another row already has.
  function typeModelChoices(current) {
    const taken = new Set(cameraTypes.map(item => item.model).filter(model => model && model !== current));
    const list = everyModelChoice().filter(option => !taken.has(option.value)).map(option => ({ value: option.value, label: option.label, ...(option.group ? { group: option.group } : {}) }));
    return current && !list.some(option => option.value === current) ? [{ value: current, label: current }, ...list] : list;
  }
  // What is wrong with each pattern, said on its part's line.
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
  const problemLine = (list, role) => '<span class="hc-defaults-problem" data-hubble-strip-text data-role="' + role + '" aria-live="polite">' + list.map(item => '<span class="' + (item.warning ? 'hc-defaults-warning' : 'hc-error-text') + '">' + esc(item.text) + '</span>').join('') + '</span>';
  // A part's own line, as Configuration's parts have (partHead, ui-configuration.js): its name as the strip's title, a
  // sentence about it, what is wrong with its patterns, and its tools.
  const defaultsPartHead = (part, name, pieces) => '<div class="cv-part-head" data-hubble-strip="actions" data-part-head="defaults-' + part + '"><h2 class="cv-part-name" data-hubble-strip-title id="hc-defaults-' + part + '">' + name + '</h2>' + pieces + '</div>';
  const defaultsSheet = (table, label, columns, body) => '<div class="hc-sheet cv-sheet-fill"><div class="hc-scroll" data-hubble-sheet-scroll><table class="hc-grid hc-defaults-table" data-hubble-sheet data-defaults-table="' + table + '" aria-label="' + label + '"><colgroup>' + columns.map(width => '<col style="width:' + width + 'px">').join('') + '</colgroup>' + body + '</table></div></div>';
  // The tab's toolbar is drawn once (initializeDefaultsTab): the wildcards, which go into the cell or box in use, and the
  // page's text size at its end, as on Configuration.
  function defaultsToolbarMarkup() {
    return '<div class="cv-strip hc-toolbar" data-hubble-strip="toolbar" role="toolbar" aria-label="Defaults tools">' +
      '<div data-hubble-group data-strip="start" data-role="defaults-wildcards"><span data-hubble-label>Insert</span>' + chip('%number%') + chip('%type%') + '</div>' +
      '<span data-hubble-strip-text data-role="defaults-note" data-hubble-tip="Saved and exported with the workspace. Changing a default leaves the devices and cameras you already have as they are; Rename cameras… puts the cameras you have on the Camera name pattern.">A name or address made here follows its device or camera to a new number. One you typed is never replaced.</span>' +
      '<span data-hubble-spacer></span><div data-hubble-group data-role="page-text-size">' + textSizeSlot() + '</div></div>';
  }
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
    const field = (label, control) => '<div data-hubble-group><span data-hubble-label>' + esc(label) + '</span>' + control + '</div>';
    return '<div class="hc-defaults cv-defaults-parts">' +
      '<section class="cv-defaults-part" data-defaults-part="devices" aria-labelledby="hc-defaults-devices">' +
      defaultsPartHead('devices', 'Devices', '<span data-hubble-strip-text>RCPs, RIOs and Gateways are numbered separately, so RCP 1 and RIO 1 can both exist.</span>' + problemLine(problems.devices, 'defaults-device-problems')) +
      defaultsSheet('devices', 'Device defaults', defaultsColumnWidths.devices, '<thead><tr>' + defaultsHeadings('devices') + '</tr></thead><tbody>' + deviceRows + '</tbody>') + '</section>' +
      '<section class="cv-defaults-part" data-defaults-part="cameras" aria-labelledby="hc-defaults-cameras">' +
      defaultsPartHead('cameras', 'Cameras',
        '<div data-hubble-group data-strip="start"><button data-hubble-button="quiet" data-hubble-key="add-camera-type" type="button" data-action="add-camera-type" data-hubble-tip="A model’s row gives its cameras a type for %type%, an address pattern of their own and a login. A model without a row uses its own name for %type%. Usernames and passwords show as typed."' + (cameraTypes.length >= 128 ? ' disabled' : '') + '>' + icon('plus') + 'Add a camera model</button>' +
        '<button data-hubble-button="quiet" data-hubble-key="review-camera-renames" type="button" data-action="review-camera-renames" data-hubble-tip="Lists every camera whose name the Camera name pattern would change, each ticked, and renames the ticked ones.">Rename cameras to this pattern…</button></div>' +
        cameraRenamesDoneLine() + problemLine(problems.cameras, 'defaults-camera-problems')) +
      // What every new camera gets, on a line of its own above the models that differ.
      '<div class="cv-defaults-fields" data-hubble-strip="actions" data-role="defaults-camera-fields">' +
      field('Camera name', defaultsInput('camera:name', defaults.camera.name, 'Camera name', { placeholder: 'Empty: Camera 1, 2, 3…', pattern: true, tip: 'What a new camera is called, such as %type% %number%. Empty names cameras Camera 1, Camera 2 and so on.' })) +
      field('Camera IP', defaultsInput('camera:ip', defaults.camera.ip, 'Camera IP', { placeholder: 'No default', pattern: true, problem: problemFor(problems.cameras, 'camera:ip'), tip: 'A new camera’s address, such as 10.20.100.1%number%. A model’s own Camera IP below is used instead; None there means its cameras have no address.' })) +
      field('Username', defaultsInput('camera:login', defaults.camera.login, 'Username', { mono: false, tip: 'Used when a model’s row has none. None in a model’s Username means its cameras have none.' })) +
      field('Priority', '<select data-hubble-field data-hubble-key="defaults:camera:priority" data-defaults-field="camera:priority" aria-label="Priority for a new camera" data-hubble-tip="Set on each camera Hubble adds, once it reports in. Change the cameras you have in Configuration’s Priority column.">' +
        [['post', 'Post · the post processor has priority'], ['camera', 'Camera · the camera has priority'], ['keep', 'Leave as the camera has it']].map(([value, label]) => '<option value="' + value + '"' + (defaults.camera.priority === value ? ' selected' : '') + '>' + label + '</option>').join('') + '</select>') +
      '</div>' +
      defaultsSheet('types', 'Camera models', defaultsColumnWidths.types, '<thead><tr>' + defaultsHeadings('types', true) + '<th scope="col" data-hubble-column-heading="end"><span class="hc-visually-hidden">Remove</span></th></tr></thead><tbody>' +
        (typeRows || '<tr><td colspan="6" class="hc-muted hc-defaults-empty">No camera models yet. Add one to give it a type, an address or a login.</td></tr>') + '</tbody>') + '</section></div>';
  }
  function renderDefaults() {
    if (!defaultsPanel) return;
    // A list's button stands for the select under it.
    const focused = document.activeElement, source = focused;
    const key = defaultsWork.contains(focused) ? source?.dataset?.defaultsField || (focused.dataset.action ? 'action:' + focused.dataset.action : '') : '';
    const caret = key && focused.tagName === 'INPUT' && focused.setSelectionRange ? [focused.selectionStart, focused.selectionEnd] : null;
    // Only the work area is drawn again: the toolbar, with the text size Hubble drew in it, stays.
    defaultsWork.innerHTML = defaultsMarkup();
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
      setAttr(input, 'aria-invalid', problem ? 'true' : null); setTip(input, problem || input.dataset.defaultsTip || '');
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
  // A value a Defaults table would not take stays in its cell as typed, red, with why under it, until it is typed again
  // or the cell changes another way (defaults-grid getCell). No toast (the owner's rule, Dec 14, 2026).
  const defaultsRefused = new Map();
  function refuseDefaultsCell(key, raw, reason, over) { defaultsRefused.set(key, { text: String(raw ?? ''), reason, over: String(over ?? '') }); }
  function commitDefaultsValue(key, raw) {
    defaultsRefused.delete(key);
    const [scope, first, second] = key.split(':'), value = typeof raw === 'boolean' ? raw : defaultsText(raw).trim();
    let kept = value;
    if (scope === 'device') {
      const row = defaults.devices[first];
      if (!row || !(second in row)) return undefined;
      if (second === 'mask' && value !== '' && (!/^\d{1,2}$/.test(value) || Number(value) > 32)) { refuseDefaultsCell(key, raw, 'A mask is a number from 0 to 32, such as 16', row.mask); return row.mask; }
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
  // A wildcard goes in where the cursor is, in the cell or box in use: the cell being typed in (a device's Name or LAN
  // IP, a model's Camera IP), else the Camera name or Camera IP box with the keyboard in it, else the place of those used
  // last. With none used yet, Hubble's editor opens on the first device name (ui-defaults-grid.js). %type% only means
  // something in Camera name, so it always goes there.
  let lastPatternBox = null;
  function insertWildcard(button) {
    const token = button.dataset.insert;
    if (token !== '%type%' && insertCellPattern(token)) return;
    const focused = document.activeElement, inBox = focused?.matches?.('#hc-defaults input[data-pattern]') ? focused.dataset.defaultsField : null;
    const key = token === '%type%' ? 'camera:name' : inBox ?? lastPatternBox;
    if (!key) { insertDevicePattern(token); return; }
    const input = defaultsPanel.querySelector('[data-defaults-field="' + CSS.escape(key) + '"]');
    if (!input) return;
    const at = input === focused, start = at ? input.selectionStart ?? input.value.length : input.value.length, end = at ? input.selectionEnd ?? start : start;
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
    // The toolbar once, then the work area the parts are drawn in: a sheet work area, as Panel settings' is.
    panel.innerHTML = defaultsToolbarMarkup() + '<div class="cv-work cv-sheet-work" data-hubble-region data-role="defaults-work"></div>';
    defaultsWork = panel.querySelector('[data-role="defaults-work"]');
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
    tab.addEventListener('click', () => { show(true); mountTextSizeTools(); sizeDefaultsSheets(); });
    nav.addEventListener('click', event => { const other = event.target.closest('[data-tab]'); if (other && other !== tab) show(false); });
    new MutationObserver(() => { if (!panel.hidden && nav.querySelector('[data-tab]:not([data-tab="defaults"])[aria-selected="true"]')) show(false); }).observe(nav, { attributes: true, subtree: true, attributeFilter: ['aria-selected'] });
    // A + button never takes the keyboard from the box it writes into: beside a box, from that box; under the device
    // table, from Hubble's editor, which would close and keep what was typed (ui-defaults-grid.js).
    panel.addEventListener('mousedown', event => {
      if (event.button === 0 && event.target.closest('[data-action="insert-wildcard"]')) event.preventDefault();
    });
    panel.addEventListener('change', event => { if (event.target.dataset?.defaultsField) commitDefaultsField(event.target); });
    // The pattern box used last is where + %number% writes once the keyboard has left it.
    panel.addEventListener('focusin', event => { if (event.target.matches?.('input[data-pattern]')) { lastPatternBox = event.target.dataset.defaultsField; lastDevicePatternCell = null; } });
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
    return 'No controller yet';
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
    return '<div data-hubble-group data-role="camera-renames-done" role="status"><span data-hubble-strip-text>' + esc(renameCount(done.entries.length) + ' renamed. ' + (done.auto ? 'Auto send sends the new names, and any it can’t send wait under Not sent.' : 'The new names wait under Not sent.')) +
      '</span><button data-hubble-button="quiet" data-hubble-key="undo-camera-renames" type="button" data-action="undo-camera-renames">Undo</button></div>';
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
      if (!wasPending) { camera.dirty.delete('name'); if (camera.sentValues) delete camera.sentValues.name; }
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
    (back ? toast : failureToast)([back ? renameCount(back) + ' back to ' + (back === 1 ? 'its old name' : 'their old names') : 'No camera was renamed back', ...notes].join(' · '));
  }
  root.addEventListener('click', event => {
    const button = event.target.closest?.('button[data-action="confirm-camera-renames"]');
    if (button && !button.disabled) confirmCameraRenames();
  });

  root.addEventListener('click', event => { if (event.target.closest?.('[data-action="open-defaults"]')) showDefaults(); });
  // The tab goes after Firmware.
  const initializeFirmwareBeforeDefaults = initializeFirmwareTab;
  initializeFirmwareTab = function() { initializeFirmwareBeforeDefaults(); initializeDefaultsTab(); };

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


  // ── Defaults' two tables on Hubble's sheet ──────────────────────────────────────────────────────
  // Devices (a name, LAN IP and mask pattern for each kind) and the camera models are sheets Hubble draws (the page
  // kit's sheet, Dec 11, 2026), as the Button Matrix draws its own: a click selects, typing opens Hubble's editor over
  // the cell, F2, Enter or a double-click edits what it holds, Enter goes down, Tab across, Escape takes it back, and
  // Delete, paste and the fill handles work on a selection. Hubble keeps undo for each table, and adding or removing a
  // camera model is a step too. A cell holds its value as text; an empty one shows what empty means (Keeps its serial,
  // No default, the mask or address a row falls back on) in Hubble's quieter text. The boxes outside the tables are
  // Hubble's fields, each with its own text undo while typed in.
  const defaultsGrids = [];
  // Each column's width at 100%, as the other sheets give theirs: a table is as wide as its columns, a lane on the sheet,
  // not stretched across the window. Camera models ends with the page's own Remove column.
  const defaultsColumnWidths = { devices: [120, 260, 260, 90], types: [220, 150, 220, 160, 160, 44] };
  // A camera model row has no ID of its own, and its place changes as rows are removed.
  const cameraTypeIds = new Map();
  let nextCameraTypeId = 1;
  const cameraTypeId = row => { if (!cameraTypeIds.has(row)) cameraTypeIds.set(row, 't' + nextCameraTypeId++); return cameraTypeIds.get(row); };
  const cameraTypeById = id => cameraTypes.find(row => cameraTypeId(row) === id);
  const defaultsGridSpecs = [
    {
      table: 'devices', label: 'Device defaults',
      columns: [{ id: 'type', label: 'Type' }, { id: 'name', label: 'Name' }, { id: 'lan', label: 'LAN IP' }, { id: 'mask', label: 'Mask' }],
      rows: () => deviceKinds.slice(), key: (rowId, columnId) => columnId === 'type' ? '' : 'device:' + rowId + ':' + columnId,
    },
    {
      table: 'types', label: 'Camera models',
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
  // Each table sits in a host that outlives the work area's redraws, so the grid and its undo do too. The host is the
  // sheet Hubble draws, and the box in it (marked as the sheet's scroller) is what the table scrolls in, both
  // ways. The table and that box outlive the redraws as well, with only their rows and headings drawn again.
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
        sizeDefaultsSheets();
      }
      // The rows change height with the page's text size, and the tab is laid out when it is first shown.
      if (grid.table && !grid.sized) { grid.sized = true; new ResizeObserver(() => sizeDefaultsSheets()).observe(grid.table); }
    }
  }
  // These sheets do not zoom (asked Dec 14, 2026: "really don't need zooms on these default pages for each sheet
  // individually"): they are drawn at the page's text size, which the toolbar sets, and each scrolls in its own box.
  // Device defaults is three rows, so its box is as tall as they are; Camera models takes the rest of the tab.
  function sizeDefaultsSheets() {
    const grid = defaultsGrids.find(item => item.spec.table === 'devices'), table = grid?.table, scroller = table?.closest('.hc-scroll');
    if (!scroller || !table.isConnected) return;
    const box = table.getBoundingClientRect();
    if (!box.height) return;
    const style = getComputedStyle(table), room = (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0);
    const height = Math.ceil(box.height + room + scroller.offsetHeight - scroller.clientHeight);
    if (parseFloat(grid.host.style.height) !== height) grid.host.style.height = height + 'px';
  }
  // The cell an operator was last in, in Name or LAN IP of the device table: where + %number% writes.
  let lastDevicePatternCell = null;
  async function mountDefaultsGrid(spec) {
    const host = document.createElement('div');
    host.className = 'hc-defaults-grid cv-sheet-fill';
    host.dataset.defaultsGrid = spec.table;
    // The controls' root; the table in it carries the mark on its own tag too (ui-defaults.js, kit-sheet-not-marked).
    host.setAttribute('data-hubble-sheet', '');
    host.setAttribute('aria-label', spec.label);
    const grid = { spec, host, controls: null, table: null, sized: false };
    defaultsGrids.push(grid);
    placeDefaultsGrids();
    const options = {
      root: host, viewport: host.querySelector('.hc-scroll') ?? defaultsPanel, extendedEditing: true, cellStates: true, cellEditor: true,
      getRows: () => spec.rows(),
      getColumns: () => spec.columns.map(column => ({ ...column, fill: column.id === 'model' || column.id === 'mask' || column.id === 'type' && spec.table === 'devices' ? 'copy' : 'series' })),
      getCell({ rowId, columnId }) {
        const cell = defaultsCell(spec.table, rowId, columnId);
        if (!cell) return null;
        const { shown, problem, ...state } = cell, key = spec.key(rowId, columnId), refused = key && defaultsRefused.get(key);
        if (refused && refused.over !== String(cell.value ?? '')) defaultsRefused.delete(key);
        else if (refused) return { ...state, value: refused.text, invalid: refused.reason };
        return { ...state, ...(!cell.value && shown && !cell.readOnly ? { inherited: true } : {}), ...(problem ? { invalid: problem } : {}) };
      },
      onEdit(batch) {
        for (const edit of batch.edits) {
          const key = spec.key(edit.rowId, edit.columnId), cell = defaultsCell(spec.table, edit.rowId, edit.columnId);
          if (!key || !cell || cell.readOnly || cell.disabledReason) continue;
          // A model pasted or filled in is one of the list's, as it was when the cell was a list of its own.
          if (cell.choices && edit.value && !cell.choices.some(choice => choice.value === edit.value)) { refuseDefaultsCell(key, edit.value, edit.value + ' is not a camera model here, or another row has it', cell.value); continue; }
          commitDefaultsValue(key, edit.value);
        }
        renderDefaults();
      },
      onSelection(address) {
        if (spec.table === 'devices' && address && devicePatternColumn(address)) { lastDevicePatternCell = { ...address }; lastPatternBox = null; }
      },
      onError: error => sheetProblem(error, sheetHitProblem(spec.label)),
    };
    try {
      grid.controls = await mountSpreadsheetControls({ ...options, history: true });
      followSheetTextSize(grid.controls, host);
    } catch (error) { sheetProblem(error, sheetNotSetUp(spec.label)); }
  }
  const typesGrid = () => defaultsGrids.find(grid => grid.spec.table === 'types')?.controls;
  const devicesGrid = () => defaultsGrids.find(grid => grid.spec.table === 'devices')?.controls;
  const devicePatternColumn = address => address.columnId === 'name' || address.columnId === 'lan';
  // A cell being typed in that takes a pattern (a device's Name or LAN IP, a model's Camera IP) gets the wildcard where
  // its caret is. False when no such cell is being typed in.
  function insertCellPattern(token) {
    for (const grid of defaultsGrids) {
      const open = grid.controls?.editing();
      if (open && open.by === 'text' && (grid.spec.table === 'devices' ? devicePatternColumn(open) : open.columnId === 'ip')) return !!grid.controls.insertText(token);
    }
    return false;
  }
  // + %number% in the toolbar puts the wildcard where the caret is in the Name or LAN IP cell being typed in, as it does
  // in a box: Hubble's editor keeps the keyboard (the button's press does not take it,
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
      ? '<div class="hc-feedback-add" data-hubble-strip="actions" data-role="feedback-add"><div data-hubble-group><select data-hubble-field data-hubble-key="feedback-add:action" data-feedback-add="action" aria-label="Action for the new default">' + choices + '</select>' +
        '<input data-hubble-field data-hubble-key="feedback-add:name" data-feedback-add="name" value="' + esc(feedbackAdding.name) + '" placeholder="Name, such as Studio" aria-label="Name of the new default" maxlength="40" spellcheck="false" autocomplete="off">' +
        '<button data-hubble-button="quiet" data-hubble-key="confirm-feedback-default" type="button" data-action="confirm-feedback-default">Add</button><button data-hubble-button="quiet" data-hubble-key="cancel-feedback-default" type="button" data-action="cancel-feedback-default">Cancel</button>' +
        '</div><span data-hubble-strip-text>Letters, digits and _, starting with a letter. Keys use it as =Name.</span></div>'
      : '';
    // A part of the tab as Devices and Cameras are (defaultsPartHead, ui-defaults.js): its line with Add a default, then
    // the list, which scrolls in its own box.
    return '<section class="cv-defaults-part" data-defaults-part="feedback" data-role="feedback-defaults" aria-labelledby="hc-defaults-feedback">' +
      defaultsPartHead('feedback', 'Feedback', '<div data-hubble-group data-strip="start">' + (feedbackAdding ? '' : '<button data-hubble-button="quiet" data-hubble-key="add-feedback-default" type="button" data-action="add-feedback-default" data-hubble-tip="Click a Looks cell to change it in the feedback editor. Actions with no row here use ' + feedbackOwn(value.moduleLabel) + ' looks.">' + icon('plus') + 'Add a default</button>') + '</div>' +
        '<span data-hubble-strip-text>How ' + esc(value.moduleLabel) + ' keys light, by action. A key that uses a default follows it, so changing a look here changes every key that uses it.</span><span data-hubble-spacer></span>') +
      adding +
      (rows
        ? '<div class="hc-feedback-scroll"><table class="hc-feedback-table" data-hubble-table data-defaults-table="feedback" aria-label="Feedback defaults"><colgroup><col style="width:200px"><col style="width:190px"><col style="width:62px"><col><col style="width:70px"><col style="width:92px"><col style="width:44px"></colgroup>' +
          '<thead><tr><th scope="col">Action</th><th scope="col">Default</th><th scope="col">Key</th><th scope="col">Looks</th><th scope="col" data-hubble-table-cell="number">Keys</th><th scope="col">New keys</th><th scope="col"><span class="hc-visually-hidden">Remove</span></th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<p class="hc-muted hc-feedback-empty">No feedback defaults yet. Add one, or save a key’s look as a default from its Feedback Color cell in the Button Matrix.</p>') +
      '</section>';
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
    catch (error) { failureToast(error.message || 'Feedback defaults could not be read'); }
  }
  // A change shows at once; Hubble's answer, here or from another window, then replaces it.
  function changeFeedbackDefaults(changes, local) {
    const before = feedbackDefaults;
    if (local) { feedbackDefaults = local(JSON.parse(JSON.stringify(feedbackDefaults))); renderFeedbackDefaults(); }
    return moduleBridge.changeFeedbackDefaults(changes).catch(error => {
      if (feedbackDefaults !== before && local) { feedbackDefaults = before; renderFeedbackDefaults(); }
      // A name Hubble refuses is said on its box by the caller (refuseField), not in a toast: a refused typed value.
      if (!feedbackNameRefused(error)) failureToast(error.message || 'The feedback defaults were not changed');
      throw error;
    });
  }
  const feedbackNameRefused = error => /is already called/.test(String(error?.message ?? ''));
  const findFeedbackDefault = id => {
    for (const action of feedbackDefaults?.actions ?? []) { const entry = action.defaults.find(item => item.id === id); if (entry) return { action, entry }; }
    return null;
  };
  function commitFeedbackName(input) {
    const found = findFeedbackDefault(input.dataset.feedbackName), name = input.value.trim();
    if (!found || name === found.entry.name) return;
    // An emptied name goes back to the one it had: no toast.
    if (!name) { input.value = found.entry.name; return; }
    void changeFeedbackDefaults([{ kind: 'rename', id: found.entry.id, name }], value => {
      for (const action of value.actions) for (const entry of action.defaults) if (entry.id === found.entry.id) entry.name = name;
      return value;
    }).catch(error => {
      // The box was drawn again meanwhile. A name Hubble refused stays as typed, red, with why; after any other failure
      // the old name goes back.
      const box = defaultsPanel?.querySelector('[data-feedback-name="' + CSS.escape(found.entry.id) + '"]');
      if (!box) return;
      if (feedbackNameRefused(error)) { box.value = name; refuseField(box, error.message); }
      else box.value = found.entry.name;
    });
  }
  function confirmFeedbackAdd() {
    const box = defaultsPanel.querySelector('[data-feedback-add="name"]'), select = defaultsPanel.querySelector('[data-feedback-add="action"]');
    const name = box?.value.trim() ?? '', actionType = select?.value ?? feedbackAdding?.actionType ?? '';
    if (!name) { refuseField(box, 'Give the default a name, such as Studio'); box?.focus(); return; }
    feedbackAdding = null;
    renderFeedbackDefaults();
    void changeFeedbackDefaults([{ kind: 'add', actionType, name }]).catch(error => { feedbackAdding = { actionType, name }; renderFeedbackDefaults(); if (feedbackNameRefused(error)) refuseField(defaultsPanel.querySelector('[data-feedback-add="name"]'), error.message); });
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
        void moduleBridge.editFeedbackDefault(button.dataset.id, { left: box.left, top: box.top, width: box.width, height: box.height }).catch(error => failureToast(error.message || 'The feedback editor could not open'));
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
  setupTourToggle.innerHTML = 'Setup tour';
  $('header-actions').append(setupTourToggle);
  // A simulated rig says so in the header, beside Live, wherever the page is.
  const simulatedPill = document.createElement('span');
  simulatedPill.className = 'cv-simulated-pill';
  simulatedPill.setAttribute('data-hubble-tag', '');
  simulatedPill.setAttribute('data-tone', 'simulated');
  simulatedPill.textContent = 'Simulated';
  simulatedPill.hidden = true;
  $('live-summary').parentElement.before(simulatedPill);

  // Sample data shown during the Setup tour on an unconfigured workspace says so clearly in the header.
  const tourSamplePill = document.createElement('span');
  tourSamplePill.className = 'cv-tour-sample-pill';
  tourSamplePill.setAttribute('data-hubble-tag', '');
  tourSamplePill.setAttribute('data-tone', 'simulated');
  tourSamplePill.setAttribute('data-hubble-tip', TOUR_SAMPLE_NOTICE);
  tourSamplePill.textContent = 'Sample data';
  tourSamplePill.hidden = true;
  $('live-summary').parentElement.before(tourSamplePill);

  function enterTourSampleIfNeeded() {
    if (tourSampleActive || !planLoaded || !needsTourSampleShow(show)) return;
    tourRealShow = show;
    tourRealDeviceOnline = new Map(devices.map(d => [d.id, d.online]));
    tourSampleActive = true;
    show = buildTourSampleShow(tourRealShow);
    drawRows();
    for (const d of devices) if (TOUR_SAMPLE_ONLINE_IDS.includes(d.id)) d.online = true;
    tourSamplePill.hidden = false;
    renderPlan();
    paintPendingSends();
    syncSummary();
  }
  function leaveTourSample() {
    if (!tourSampleActive) return;
    const restoredOnline = tourRealDeviceOnline;
    show = tourRealShow ?? emptyShow();
    tourSampleActive = false;
    tourRealShow = null;
    tourRealDeviceOnline = null;
    tourSamplePill.hidden = true;
    drawRows();
    if (restoredOnline) for (const d of devices) if (restoredOnline.has(d.id)) d.online = restoredOnline.get(d.id);
    renderPlan();
    paintPendingSends();
    syncSummary();
  }

  const setupGuideNamed = d => { const name = String(d.name ?? '').trim(); return !!name && name.toLowerCase() !== String(d.serial ?? '').trim().toLowerCase(); };
  function setupGuideFacts() {
    if (tourSampleActive && tourRealShow) {
      const realDevices = planDeviceRows(tourRealShow);
      const realCameras = cameraRows(tourRealShow);
      const realPending = changeGroups(tourRealShow, planLive).reduce((sum, group) => sum + group.lines.length, 0);
      return {
        loaded: setupGuideLoaded,
        controllers: realDevices.length,
        online: realDevices.filter(d => tourRealDeviceOnline?.get(d.id)).length,
        unnamed: realDevices.filter(d => !setupGuideNamed(d)).length,
        cameras: realCameras.length,
        pending: realPending,
        ready: realPending,
        remiCopies: 0,
        keys: setupGuideKeys,
        pressed: setupGuidePressed,
        simulated: !!moduleBridge?.simulated,
      };
    }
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
    { step: 'find', tab: 'setup', at: () => inPanel('[data-part-head="devices"] [data-action="add-controller"]'), title: 'Add controller',
      what: f => 'Finds your RCPs, RIOs and Gateways. Press Discover in its window, or type a serial number or IP. It only reads them, so nothing on them changes.' + (f.simulated ? ' This is Simulated: it finds a simulated RIO and two RCPs on any network.' : ''),
      todo: 'Open it, press Discover, then Add… each controller and say what it is for.' },
    { step: 'find', tab: 'setup', at: () => [root.querySelector('[data-role="setup-sheet"] th[data-add-rcp]'), ...sheetLine(fieldHead(cameraSetupSheet, 'sourceType'))].filter(Boolean), title: 'Plan before they arrive', tag: 'Type and + RCP',
      what: 'The cameras can be planned before any controller is here. Set each camera’s Type to RIO, RCP or Master, and press + RCP for each RCP you are waiting for. LAN IPs come from Defaults.',
      todo: 'Optional. Plan what you are waiting for.' },
    { step: 'name', tab: 'setup', at: () => sheetLine(deviceHead('name')), title: 'Name', what: 'RCPs and Gateways have the name your crew uses: type over it. A RIO is named after its camera by itself. Keys, lists and the REMI lane all show these names.', todo: 'Click an RCP’s name and type over it.' },
    { step: 'name', tab: 'setup', at: () => sheetLine(deviceHead('status')), title: 'Status', what: 'Online or Offline, read from the controller. Refresh all, top right, reads every controller again and changes nothing on this page.' },
    { step: 'name', tab: 'setup', at: () => sheetLine(deviceHead('lan'), deviceHead('additional')), title: 'LAN IP', what: 'Each controller’s address on the camera network, from Defaults or typed here. More LAN IPs, WAN and custom connection IPs are behind the settings button at the end of the row.' },
    { step: 'name', tab: 'setup', at: () => dropdownFor(root.querySelector('[data-role="project"]')), title: 'Project',
      what: 'The setup this page is showing: its cameras, controllers, REMI and Defaults. Everything you change is saved into it. Each show can have its own: choose New project here, and switch between them here or on the Projects tab. Opening a project sends nothing. Whatever its controllers hold differently waits under Not sent.',
      todo: 'Nothing to do for one show. For another show, choose New project.' },
    { step: 'name', tab: 'setup', at: () => root.querySelector('[data-action="pick-master"]'), title: 'Master',
      what: 'The one RCP or Gateway your show runs from. A key whose Cyanview Controller is Master RCP goes to it, and a camera whose Type is Master sits on it. Change it here and both follow.',
      todo: 'Pick your master.' },
    { step: 'name', tab: 'setup', at: () => root.querySelector('th[data-camera-lane="remi"] [role="switch"]'), title: 'Auto', tag: 'Auto',
      what: 'On, a new camera goes on to the Master by itself. One you took off the Master stays off.',
      todo: 'Optional. Turn it on if every camera ends up on the master.' },
    { step: 'cameras', tab: 'setup', at: () => inPanel('[data-part-head="cameras"] [data-control="camera-count"]'), title: 'Number of cameras', what: 'Adds or removes camera rows. New rows join the end.', todo: 'Set how many cameras you have.' },
    { step: 'cameras', tab: 'setup', at: () => sheetLine(...['name', 'model', 'ip', 'port', 'login', 'password'].map(field => fieldHead(cameraSetupSheet, field))), title: 'Camera details',
      what: 'Each camera’s name, model, address and login, so the controller can reach it. Port, username and password are folded behind the + on Camera. The Defaults tab fills in a new camera’s name, address and login.', todo: 'Fill these in for each camera.' },
    { step: 'cameras', tab: 'setup', at: () => sheetLine(fieldHead(cameraSetupSheet, 'sourceType')), title: 'Type',
      what: 'What the camera is controlled by: a RIO, an RCP, or the Master. It can be set before the controller is here, and a camera that is working stays on its controller until the new one is assigned. A cell copies, pastes and fills down like any other.',
      todo: 'Choose RIO, RCP or Master for each camera.' },
    { step: 'cameras', tab: 'setup', at: () => sheetLine(fieldHead(cameraSetupSheet, 'source')), title: 'Controller', what: 'The controller the camera is on. Pick one that was found or a spare, share or swap another camera’s, or type a serial number. Assigning a controller never changes a camera’s number, name or IP.', todo: 'Check each camera is on the right controller.' },
    { step: 'send', tab: 'setup', at: () => root.querySelector('[data-action="toggle-pending-sends"]'), title: 'Not sent', what: 'Every change waits here, and nothing reaches a controller until it is sent. The bottom right says All changes verified once the controllers have it.', todo: 'Press Send all.' },
    { step: 'send', tab: 'setup', at: () => root.querySelector('[data-slot="send-mode"]'), title: 'Send mode', what: 'Manual waits for you to press Send all. Auto send sends each camera setting as you make it. Changes of controller wait for Send all in both.' },
    { step: 'remi', tab: 'setup', at: () => sheetLine(root.querySelector('[data-controller="' + cameraSetupSheet + '"] th.hc-camera-band-remi')), title: 'REMI', what: 'One column for the Master and one for each other RCP. Fill a circle to put the camera on that RCP too, and empty it to take it off. Source marks the controller the camera is set up on. A press on an RCP’s name adds or removes every camera.', todo: 'Optional. Skip it if each camera is on one RCP.' },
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
    '<div class="cv-tour-step"><b class="cv-tour-marker"></b><span class="cv-tour-step-title"></span><span class="cv-tour-sample-badge" data-hubble-tag data-tone="simulated" hidden>Sample data</span><span class="cv-tour-count"></span></div>' +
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
    tourPart('.cv-tour-sample-badge').hidden = !tourSampleActive;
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
    enterTourSampleIfNeeded();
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
    leaveTourSample();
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
    tourSamplePill.hidden = !tourSampleActive;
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
    open.devices = show.controllers.length;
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
      failureToast(error?.message || 'That could not be done');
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
        selectedResults.clear();
        takePlan(plan, { ...place, deviceFilter: 'all' });
      } while (projectReloadAgain);
    } catch (error) {
      failureToast(error?.message || 'The project could not be loaded');
    } finally {
      projectReloading = false;
    }
  }
  // The header and the Projects tab follow the devices and cameras as they change.
  const syncSummaryBeforeProjects = syncSummary;
  syncSummary = function() { syncSummaryBeforeProjects(); if (projectList.projects.length) paintProjects(); };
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
    // An emptied name goes back to the one it had, which is the answer: no toast.
    if (!name) { input.value = project.name; return; }
    if (name === project.name) { input.value = project.name; return; }
    if (projectList.projects.some(other => other !== project && other.name.toLocaleLowerCase() === name.toLocaleLowerCase())) { refuseField(input, 'There is already a project called ' + name); return; }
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
      failureToast(error?.message || 'The project could not be renamed');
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
    if (!name) { refuseField(input, 'Give the project a name'); input.focus(); return; }
    if (projectList.projects.some(project => project.name.toLocaleLowerCase() === name.toLocaleLowerCase())) { refuseField(input, 'There is already a project called ' + name); input.focus(); input.select(); return; }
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
      else if (event.key === 'Escape') { event.stopPropagation(); input.value = input.defaultValue; setAttr(input, 'aria-invalid', null); setTip(input, ''); input.blur(); }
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
    const after = nav.querySelector('#hc-tab-cameras');
    if (after) after.after(panelTabButton); else nav.append(panelTabButton);
    panelSection = document.createElement('section');
    panelSection.id = 'hc-panel-settings'; panelSection.className = 'hc-panel cv-tab'; panelSection.setAttribute('role', 'tabpanel'); panelSection.setAttribute('aria-labelledby', 'hc-tab-panel'); panelSection.hidden = true;
    panelSection.innerHTML = '<div class="cv-strip hc-toolbar" data-hubble-strip="toolbar" role="toolbar" aria-label="Panel settings tools">' +
      '<div data-hubble-group data-strip="start"><button type="button" data-hubble-button="quiet" data-hubble-key="panel-copy" data-action="panel-copy" disabled>' + icon('copy') + 'Copy to other RCPs</button><button type="button" data-hubble-button="quiet" data-hubble-key="panel-presets" data-hubble-count="0" data-action="panel-presets">' + icon('bookmark') + 'Presets</button></div>' +
      '<div data-hubble-group data-strip="commands"></div><span data-hubble-spacer></span>' +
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
    // The form is checked before the question, as the unit checks it (support-capture/protocol.ts): a box that is not
    // filled in right says why on itself, and nothing is asked or sent. No toast (the owner's rule, Dec 14, 2026).
    const targetBox = captureSection.querySelector('[data-role="capture-target"]'), minutesBox = captureSection.querySelector('[data-role="capture-minutes"]');
    const [targetIp, targetPort] = target.split(':');
    const targetWrong = capture.filter === 'easy' ? (!ipv4(targetIp ?? '') ? 'Enter the IP address of the device' : targetPort !== undefined && !(/^\d{1,5}$/.test(targetPort) && Number(targetPort) >= 1 && Number(targetPort) <= 65535) ? 'Port must be between 1 and 65535' : '') : capture.filter === 'advanced' && !target ? 'Enter a tcpdump filter expression' : '';
    const minutesWrong = minutes && !(/^\d{1,4}$/.test(minutes) && Number(minutes) >= 1 && Number(minutes) <= 1440) ? 'Time limit is 1 to 1,440 minutes' : '';
    if (targetWrong) { refuseField(targetBox, targetWrong); targetBox.focus(); return; }
    if (minutesWrong) { refuseField(minutesBox, minutesWrong); minutesBox.focus(); return; }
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
      else if (button?.dataset.action === 'capture-reveal' && capture.saved) void captureCommand('reveal', () => moduleBridge.captureReveal(capture.saved.path).catch(() => { throw new Error('Finder could not show the capture. It is in Downloads › Cyanview captures.'); }));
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
  // By controller, which was the REMI Matrix tab's view and then a page of each controller's camera sheets, is the
  // Devices part's other view: each controller's own sheet in place of the devices' sheet (showControllerView, below).
  const retiredTabs = new Set(['devices', 'discovery', 'assignment']);
  const partNames = { cameras: 'Cameras', devices: 'Devices' };
  // A part's own line, made of the kit's pieces so it has Hubble's look and can become a kit mark with little change:
  // the fold as a real button that says what it folds (aria-expanded, aria-controls), the name as a heading with how
  // many it holds as Hubble's count (data-hubble-count), what needs attention as the strip's text, and the tools that
  // act on that part alone in the same actions strip.
  const partBodyId = { cameras: 'hc-part-cameras', devices: 'hc-part-devices' };
  const partHead = part => '<div class="cv-part-head" data-hubble-strip="actions" data-part-head="' + part + '">' +
    '<button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="toggle-part:' + part + '" data-action="toggle-part" data-part="' + part + '" aria-expanded="true" aria-controls="' + partBodyId[part] + '" aria-label="Fold ' + partNames[part] + '">' + icon('chevron-down') + '</button>' +
    '<h2 class="cv-part-name" data-hubble-strip-title data-role="' + part + '-part-name">' + partNames[part] + '</h2><span class="cv-part-text" data-role="' + part + '-part-summary"></span><span data-hubble-spacer></span></div>';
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
    // Never moved, the devices are as tall as their rows and the cameras as tall as theirs, which can leave room under
    // the devices. Once dragged the devices have a height and the cameras take the rest, so the drag starts from the
    // devices reaching the end of the page: the bar stays under the pointer instead of dropping by the room left over.
    const pointerId = event.pointerId, startY = event.clientY, group = partGroup('devices');
    const startHeight = group.style.height ? group.getBoundingClientRect().height : Math.max(group.getBoundingClientRect().height, foldedDevicesHeight());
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
  // ── By controller ──
  // The Devices part can show each controller with the cameras that are on it, in place of the list.
  const controllerView = () => root.querySelector('[data-role="controller-view"]');
  let devicesViewControl = null;
  function placeDevicesHead() {
    const head = root.querySelector('.cv-part-head[data-part-head="devices"]');
    if (!head) return;
    for (const tools of head.querySelectorAll('[data-controllers-only]')) tools.hidden = !remiByController;
    const columns = head.querySelector('[data-device-columns]'); if (columns) columns.hidden = remiByController;
    const view = controllerView(), shown = remiByController && tab === 'setup', changed = view.hidden === shown;
    $('device-sheet').hidden = shown; view.hidden = !shown;
    devicesViewControl?.refresh();
    if (changed) renderCameras();
  }
  const viewBody = document.createElement('div');
  /** The layout choice is made the first time View opens, since nothing outside the page is looked through for controls. */
  function placeViewControls() { placeControls(); }
  function buildConfigurationPage() {
    const tabButton = root.querySelector('#hc-tab-cameras'), panel = root.querySelector('#hc-setup'), strip = panel.querySelector('.cv-strip'), listElement = panel.querySelector('.hc-controller-list');
    tabButton.dataset.label = 'Configuration'; tabButton.textContent = 'Configuration'; tabButton.setAttribute('data-hubble-key', 'tab-configuration');
    for (const old of root.querySelectorAll('#hc-tab-devices')) { old.hidden = true; old.tabIndex = -1; }
    root.querySelector('.hc-tabs').prepend(tabButton);
    const camerasGroup = partGroup('cameras'), devicesGroup = partGroup('devices');
    camerasGroup.insertAdjacentHTML('afterbegin', partHead('cameras'));
    devicesGroup.insertAdjacentHTML('afterbegin', partHead('devices'));
    const camerasHead = camerasGroup.querySelector('.cv-part-head'), devicesHead = devicesGroup.querySelector('.cv-part-head');
    // The Cameras line: how many, how many need a controller, what was found or Discover, then Columns, View and more.
    const count = strip.querySelector('[data-strip="start"]'), look = strip.querySelector('[data-strip="view"]'), title = camerasHead.querySelector('[data-hubble-strip-title]');
    count.classList.add('cv-bare');
    title.insertAdjacentHTML('afterend', '<button type="button" class="cv-chip" data-hubble-own="The count of unassigned cameras is drawn in Not sent’s colours, as a filter that stays on" data-hubble-key="unassigned-only" data-action="unassigned-only" aria-pressed="false" hidden></button>');
    title.after(count);
    $('cameras-part-summary').insertAdjacentHTML('afterend', '<button type="button" data-hubble-button="quiet" data-hubble-key="cancel-swap" data-action="cancel-swap" hidden>Cancel swap</button><button type="button" data-hubble-button="other" data-hubble-key="add-found-line" data-action="add-found-line" hidden></button><button type="button" data-hubble-button="quiet" data-hubble-key="discover" data-action="add-controller" hidden>' + icon('search') + 'Discover controllers</button>');
    camerasHead.append(look);
    camerasHead.insertAdjacentHTML('beforeend', '<button type="button" data-hubble-button="quiet" data-hubble-key="view-menu" data-action="view-menu" aria-haspopup="dialog">View</button><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="cameras-more" data-action="cameras-more" aria-label="More camera actions" aria-haspopup="menu">' + icon('ellipsis') + '</button>');
    // View holds how the sheets are drawn: the cameras in rows or columns, the text size, and each sheet's zoom.
    viewBody.innerHTML = '<div class="cv-view-row"><span>Layout</span><span class="cv-bare">' + cameraViewControl(cameraSetupSheet) + '</span></div><div class="cv-view-row"><span>Text size</span>' + textSizeSlot(cameraSetupSheet) + '</div><div class="cv-view-row"><span>Cameras zoom</span>' + sheetZoomSlot(cameraSetupSheet) + '</div><div class="cv-view-row"><span>Devices zoom</span>' + sheetZoomSlot('devices') + '</div>';
    viewBody.className = 'cv-view-menu';
    mountPopover({ anchor: action('view-menu'), body: viewBody, label: 'View', align: 'end', width: 330, onOpen: () => { placeViewControls(); mountTextSizeTools(); }, onError: error => console.error('Cyanview:', error) });
    strip.hidden = true;
    $('setup-sheet').id = partBodyId.cameras; $('device-sheet').id = partBodyId.devices;
    $('device-sheet').insertAdjacentHTML('afterend', '<div class="cv-controller-view" id="hc-part-controllers" data-role="controller-view" data-hubble-region aria-label="Devices by controller" hidden></div>');
    controllerView().append($('controllers'));
    listElement.classList.add('cv-config-parts');
    listElement.append(devicesGroup);
    devicesGroup.insertAdjacentHTML('beforebegin', '<div class="cv-parts-divider" role="separator" aria-orientation="horizontal" tabindex="0" aria-label="Resize Cameras and Devices" aria-controls="' + partBodyId.devices + '" title="Drag to give Cameras or Devices more room; double-click to put it back"><span aria-hidden="true"></span></div>');
    devicesHead.querySelector('[data-hubble-strip-title]').insertAdjacentHTML('afterend', '');
    $('devices-part-summary').insertAdjacentHTML('afterend', '<button type="button" data-hubble-button="other" data-hubble-key="add-controller" data-action="add-controller">' + icon('plus') + 'Add controller</button>');
    const expandAll = action('toggle-all-controllers'), slot = document.createElement('span');
    slot.className = 'cv-control-slot cv-bare';
    expandAll.setAttribute('data-controllers-only', '');
    devicesHead.append(expandAll, slot);
    devicesHead.insertAdjacentHTML('beforeend', '<div data-device-columns data-hubble-tip="Choose which columns Devices shows"></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="devices-more" data-action="devices-more" aria-label="More device actions" aria-haspopup="menu">' + icon('ellipsis') + '</button>');
    root.querySelector('[data-role="devices-view-tools"] [data-device-columns]')?.remove();
    void hubbleSegmented({ root: slot, label: 'View', layout: 'inline', getState: () => ({ value: remiByController ? 'controllers' : 'list', options: [{ value: 'list', label: 'Device list' }, { value: 'controllers', label: 'By controller' }] }), onValueChange: value => { remiByController = value === 'controllers'; placeDevicesHead(); remember(); } }).then(mounted => { devicesViewControl = mounted; });
    placeDevicesHead(); icons(); paintConfigurationParts();
  }
  const initializeBeforeConfiguration = initializeDeviceWorkflow;
  initializeDeviceWorkflow = function() { initializeBeforeConfiguration(); buildConfigurationPage(); };
  const setTabBeforeConfiguration = setTab;
  setTab = function(next, save = true) {
    // What asks for Devices or the matrix wants the cameras over the devices' list. What asks for the old page of each
    // controller's sheets gets Configuration with its devices by controller.
    if (retiredTabs.has(next)) { remiByController = false; next = 'setup'; }
    else if (next === 'cameras') { remiByController = true; next = 'setup'; }
    const shown = setTabBeforeConfiguration(next, save);
    placeDevicesHead();
    return shown;
  };
  // What each part holds, on its line.
  function paintPartSummaries() {
    const none = needsController(show), button = action('unassigned-only'), offline = devices.filter(d => d.online === false).length, found = planLoaded ? foundControllers().filter(row => !ignoredControllers.has(row.serial)) : [], swap = planLoaded ? waitingSwap() : null;
    setAttr($('cameras-part-name'), 'aria-label', 'Cameras, ' + cameras.length);
    if (button) { if (!none.length && unassignedOnly) { unassignedOnly = false; renderCameras(); } button.hidden = !none.length; setText(button, countOf(none.length, 'camera') + ' unassigned'); setAttr(button, 'aria-pressed', String(unassignedOnly)); setTip(button, unassignedOnly ? 'Show every camera' : 'Show only unassigned'); }
    const incomplete = cameras.filter(camera => camera.model === 'Choose model…').length, refusedCells = [...cameraRefused.entries()].map(([key, refused]) => ({ name: 'Camera ' + (cameras.find(camera => key.startsWith(camera.id + ':'))?.number ?? ''), reason: refused.reason }));
    const offer = !swap && found.length > 0, discover = !swap && !found.length && none.length > 0 && cameras.length > 0;
    setText($('cameras-part-summary'), swap ? swap.text : [cameras.length && !none.length ? 'All cameras assigned' : '', incomplete ? incomplete + (incomplete === 1 ? ' needs a model' : ' need a model') : '', refusedCells.length === 1 ? refusedCells[0].name + ': ' + refusedCells[0].reason : refusedCells.length ? refusedCells.length + ' values not taken' : '', offer ? found.length > 1 ? found.length + ' controllers found' : shortName(found[0].serial) + ' found' : ''].filter(Boolean).join(' · '));
    setAttr($('cameras-part-summary'), 'data-tone', swap ? 'wait' : null);
    action('cancel-swap').hidden = !swap;
    const line = action('add-found-line'); line.hidden = !offer; setText(line, found.length > 1 ? 'Add controllers…' : 'Add controller…');
    root.querySelector('[data-hubble-key="discover"]').hidden = !discover;
    setAttr($('devices-part-name'), 'data-count', devices.length); setAttr($('cameras-part-name'), 'data-count', cameras.length);
    setAttr($('devices-part-name'), 'aria-label', 'Devices, ' + devices.length);
    setText($('devices-part-summary'), countOf(devices.length, 'controller') + (offline ? ' · ' + offline + ' offline' : ''));
  }
  // ── The two lines' menus ──
  function openCamerasMenu(button) {
    const other = show.cameras.filter(camera => camera.type !== 'RIO');
    popMenu(button, 'More camera actions', [
      { id: 'all-rio', label: 'Set all cameras to RIO', group: 'set', disabled: other.length ? '' : 'All are RIO', run: () => { if (editPlan(countOf(other.length, 'camera') + ' set to RIO', plan => other.reduce((next, camera) => setType(next, camera.id, 'RIO'), plan)) === '') toastWithUndo(countOf(other.length, 'camera') + ' set to RIO. Current controllers remain active until RIOs are assigned.'); } },
      { id: 'clear-workspace', label: 'Clear workspace…', group: 'clear', danger: true, disabled: show.cameras.length || show.controllers.length ? '' : 'Nothing to clear', run: () => void askClearWorkspace() },
    ]);
  }
  async function addFirstCameras() {
    const answer = await promptForm({ title: 'Add cameras', submitLabel: 'Add cameras', fields: [{ id: 'count', label: 'Number of cameras', type: 'number', value: 1, min: 1, max: cameraCountLimit, required: true }] });
    const count = Math.round(Number(answer?.count));
    if (count > 0) setCameraCount(cameraSetupSheet, count);
  }
  async function askClearWorkspace() {
    if (!await askFirst({ title: 'Clear the workspace?', message: 'All cameras and controllers are removed from this page. Controller configurations are not changed.', confirmLabel: 'Clear workspace', danger: true })) return;
    closeSidePanel();
    editPlan('Workspace cleared', plan => ({ ...plan, cameras: [], controllers: [], removals: [], waiting: [], aliases: {}, master: { ...plan.master, id: '' } }), { undo: true });
  }
  function openDevicesMenu(button) {
    const others = show.controllers.filter(row => row.kind !== 'RIO' && row.serial), there = show.controllers.filter(row => observed.existing?.[row.id]?.length && !row.clearFirst), saved = savedControllers().length;
    popMenu(button, 'More device actions', [
      { id: 'saved', label: 'Saved controllers…', note: saved ? String(saved) : '', group: 'lists', run: () => openAddController() },
      { id: 'history', label: 'History', group: 'lists', run: () => openHistory() },
      ...(there.length ? [{ id: 'existing', label: 'Delete cameras not on the sheet…', group: 'clear', danger: true, run: () => void askDeleteExisting(there) }] : []),
      { id: 'clear-rcps', label: 'Clear RCPs and Gateways…', group: 'clear', danger: true, disabled: others.length ? '' : 'None here', run: () => void askClearControllers(others) },
    ]);
  }
  /** Choosing a camera marks its controller in Devices. */
  function markCameraDevice(cameraId) { const camera = cameraId && planCamera(cameraId), host = camera && hostOf(show, camera); if (host && host.id !== selectedDeviceId) { selectedDeviceId = host.id; renderDeviceSheet(); } }
  const syncBeforeConfiguration = syncSummary;
  syncSummary = function() { syncBeforeConfiguration(); paintConfigurationParts(); paintPartSummaries(); };
  root.addEventListener('click', event => {
    const button = event.target.closest?.('button[data-action]');
    switch (button?.dataset.action) {
      case 'cameras-more': openCamerasMenu(button); break;
      case 'devices-more': openDevicesMenu(button); break;
      case 'history': openHistory(); break;
      case 'cancel-swap': { const swap = waitingSwap(); if (swap) editPlan('Swap cancelled', plan => swapControllers(plan, swap.a, swap.b), { undo: true }); break; }
      case 'add-found-line': { const found = foundControllers().filter(row => !ignoredControllers.has(row.serial)); if (found.length === 1) void openAssign({ found: found[0] }); else openAddController(); break; }
      case 'add-first': addFirstCameras(); break;
    }
  });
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
    moduleBridge.openWindow(part.view, part.title).catch(() => failureToast('Hubble could not open ' + part.title + ' in its own window.'));
  }
  if (partWindow) {
    root.classList.add('cv-part-window');
    const nav = root.querySelector('.hc-tabs');
    nav.hidden = true;
    nav.parentElement.hidden = true;
    // A window of one part has no row of tabs, so what stood at its end is in the header.
    root.querySelector('[data-role="send-mode-control"]').before($('header-actions'));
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
  for (const [name, value] of [['data-hubble-button', 'quiet'], ['data-hubble-key', 'refresh-all'], ['data-busy-verb', 'Refreshing'], ['data-action', 'refresh-all']]) refreshAllButton.setAttribute(name, value);
  refreshAllButton.innerHTML = icon('refresh-cw') + 'Refresh all';
  // It is at the end of the tabs row, between History and the tour, so it is in one place whichever tab is open.
  $('header-actions').prepend(refreshAllButton);
  refreshAllButton.insertAdjacentHTML('beforebegin', '<button type="button" data-hubble-button="quiet" data-hubble-key="history" data-action="history" aria-pressed="false">History</button>');

  initializeDeviceWorkflow();initializeFirmwareTab();syncFilter();renderLans();renderCameras();setTab('devices',false);restore(window.openai?.widgetState);
  if(moduleBridge)void initializeBackend();else root.hidden=false;
  window.addEventListener('openai:set_globals',event=>{const snapshot=event.detail?.globals?.widgetState;if(snapshot&&JSON.stringify(snapshot.privateContent)!==lastSavedPrivateContent)restore(snapshot);});
  if(globalThis.Tweak){const tweak=new globalThis.Tweak({container:root,onChange:updateDesign});tweak.addSelect(ui,'density',{label:'Row density',options:['Compact','Comfortable']});tweak.addToggle(ui,'serials',{label:'Use full device serials'});}
})();
