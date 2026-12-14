import { connectModuleFrontend, ModuleFrontendValueSchema } from '@hubble/module-sdk/frontend';
import { mountSpreadsheetSheets,mountSpreadsheetToolbar,prepareSpreadsheetRuntime,type SpreadsheetAddress } from '@hubble/module-sdk/spreadsheet-controls';
import { mountSegmented,mountSwitch,type MountedControl } from '@hubble/module-sdk/controls';
import { attachPage,mountSidePanel,promptForm } from '@hubble/module-sdk/page-kit';
import { cameraLabel, alertChoices, alertsOn, autoSendOn, liveOn, readFieldIds, sameValue, type AlertChoices, groups, fields, fieldById, valueOf, clone, validHost, activeSheetId, isFlipped, sheetList, sheetRowCount, addSheet, renameSheet, removeSheet, moveSheet, setOrientation, viewChange, setCameraCount, cameraHasData, loginVisible, type Camera, type CameraDocument, type CellEdit, type Field, type Mutation, type Orientation } from './model.js';
import { DraftStore, followSaved, type SaveReceipt } from './draft-store.js';
import { createCameraGrid } from './ui-grid.js';
import { mountPresetsView } from './presets-view.js';
import { applyMutation } from './model.js';
import { changedElsewhere,elsewhereWords,report,setBusy,setCount,setTip,setTone,submitWithUndo } from './notices.js';
import type { Observations } from './backend.js';
import './page.css';
import modulePackage from '../package.json' with { type: 'json' };

// Hubble's sheet runtime starts loading now, so each sheet is drawn at its kept zoom from its first frame.
prepareSpreadsheetRuntime();

type Snapshot=SaveReceipt&{observations:Observations;sequence?:number};
const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
// The header shows this build's version beside the module's name.
el('app-version').textContent = `v${modulePackage.version}`;
// Every piece on this page is Hubble's page kit: the manifest requires it, so the page has no look of its own and no
// copy of any piece for an older Hubble.
const saveStatus=el('save-status'),pendingStatus=el('pending-status');
const make=<K extends keyof HTMLElementTagNameMap>(tag:K,marks:Record<string,string>={},text?:string)=>{const node=document.createElement(tag);for(const [name,value]of Object.entries(marks))node.setAttribute(name,value);if(text!==undefined)node.textContent=text;return node;};
const input=(id:string)=>el<HTMLInputElement>(id);
// The page is drawn again on every update from the cameras. Writing text again, even the same text, replaces it,
// which drops a highlight on it: so text is written only where it differs from what is drawn.
const setText=(node:Element,value:string)=>{if(node.textContent!==value)node.textContent=value;};
/** Makes `drawn` hold what `wanted` holds, marks included, leaving alone every text that is already right. */
function keepDrawn(drawn:Element,wanted:Element){
  const next=[...wanted.childNodes];let index=0;
  for(;index<next.length;index++){
    const now=drawn.childNodes[index],other=next[index]!;
    if(!now||now.nodeName!==other.nodeName)break;
    if(now instanceof Element){
      const from=other as Element;
      if(now.getAttributeNames().join()!==from.getAttributeNames().join()||from.getAttributeNames().some(name=>now.getAttribute(name)!==from.getAttribute(name)))break;
      keepDrawn(now,from);
    }else if(now.nodeValue!==other.nodeValue)now.nodeValue=other.nodeValue;
  }
  while(drawn.childNodes.length>index)drawn.lastChild!.remove();
  drawn.append(...next.slice(index));
}
let active:SpreadsheetAddress|undefined,observations:Observations={};
// What the operator pressed that is still running. Only that button says so: it keeps its look and reads as the verb.
// The others it holds back are plainly off, each with the reason in its tooltip.
let busy:''|'refresh'|'send'='';
// The cameras a send was pressed for, and whether it was one of the two Send all buttons or one camera's Send.
let sendingAll=false;const sendingRows=new Set<string>();
/** Off, with the reason for the resting pointer, or on with what the button does (or nothing). */
function setOff(button:HTMLButtonElement,reason:string,otherwise=''){button.disabled=!!reason;setTip(button,reason||otherwise);}
// Per camera: settings not yet handed to the camera worker, so Cancel can still take them back.
const unsent=new Map<string,{id:string;value:string}[]>();
let lastSaveError='';
// Hubble delivers state on its own slow cycle, so an older copy can arrive after a newer reply.
let newestState=0;
// Which Live run is following the worker's changes. Nothing follows until the page has finished starting.
let liveRun=0,following=false,pageReady=false;
function adopt(next:{observations?:Observations;sequence?:number}){
  if(!next.observations)return;
  if(typeof next.sequence==='number'){if(next.sequence<newestState)return;newestState=next.sequence;}
  observations=next.observations;
}
/** A window opened for a part this version doesn't have, such as one a later version named. */
class PartGone extends Error {}
try {
  const client=await connectModuleFrontend(window);
  // Hubble keeps focus through a redraw, gives the tabs and toolbars their arrow keys and reads the status aloud. Its
  // mounts need it first.
  const attached=await attachPage({root:el('app')});
  // A window HubDash opened for Cameras or Presets shows that part alone, with no tabs, and never saves which tab or camera
  // sheet is open: the whole page opens where the operator left it. The Cameras window shows the camera sheet the plan has open.
  const part=client.view;
  if(part!==null&&part!=='cameras'&&part!=='presets'){client.dispose();throw new PartGone();}
  const initial=await client.call('snapshot') as unknown as Snapshot;
  adopt(initial);
  const store=new DraftStore(initial,async(operation:Mutation)=>{
    const reply=await client.call('save',ModuleFrontendValueSchema.parse({operation})) as unknown as Snapshot;
    adopt(reply);return reply;
  });
  // Hubble's text size tool for the camera sheet, mounted once the sheet is (below).
  let textControls:Awaited<ReturnType<typeof mountSpreadsheetToolbar>>|undefined;
  const submitSheets=(operation:Mutation|null)=>{if(operation)store.submit(operation);};
  const sheetTabs=await mountSpreadsheetSheets({
    root:el('sheet-tabs'),
    getState(){const document=store.document,list=sheetList(document);return {sheets:list.map(({id,name})=>({id,name})),activeSheetId:activeSheetId(document),counts:new Map(list.map(sheet=>[sheet.id,sheetRowCount(document,sheet)]))};},
    onSelect(sheetId){if(part===null&&sheetId!==activeSheetId(store.document))store.submit({kind:'select-sheet',sheetId},false);},
    onCreate:name=>submitSheets(addSheet(store.document,crypto.randomUUID(),name)),
    onRename:(sheetId,name)=>submitSheets(renameSheet(store.document,sheetId,name)),
    onRemove:sheetId=>submitSheets(removeSheet(store.document,sheetId)),
    onReorder:(sheetId,beforeId)=>submitSheets(moveSheet(store.document,sheetId,beforeId))
  });
  // Cameras and Presets are the tabs at the top. Presets has its own toolbar and sheet; the camera sheets and their
  // tab bar along the bottom belong to Cameras. Which one is open is saved with the plan, like the open camera sheet.
  let presets:Awaited<ReturnType<typeof mountPresetsView>>|undefined,presetsLoading:Promise<void>|undefined,presetsOpen=false;
  const cameraTab=el<HTMLButtonElement>('tab-cameras'),presetsTab=el<HTMLButtonElement>('tab-presets');
  /** A tab's count is the number Hubble draws after its words, and is read with them. */
  function showCount(tab:HTMLElement,words:string,count:number|undefined){setCount(tab,count??0);const label=count?words+', '+count:words;if(tab.getAttribute('aria-label')!==label)tab.setAttribute('aria-label',label);}
  function showPresetsCount(){showCount(presetsTab,'Presets',presets?.count);}
  function loadPresets():Promise<void>{
    return presetsLoading??=(async()=>{
      try {
        presets=await mountPresetsView({client,report,onChange:showPresetsCount});
        showPresetsCount();
        if(presetsOpen)presets.show();
      } catch(error){
        // Says why, and offers the one thing that can help.
        // The failed state is in the presets area only while it says something (see ui/index.html).
        el('preset-loading').hidden=true;el('preset-area').append(el<HTMLTemplateElement>('preset-failed-state').content.cloneNode(true));
        el('preset-failed-reason').textContent=error instanceof Error&&error.message?error.message:'The presets did not answer.';
        el('preset-retry').addEventListener('click',()=>{el('preset-failed').remove();el('preset-loading').hidden=false;void loadPresets();},{once:true});
        presetsLoading=undefined;
      }
    })();
  }
  function openPresets(open:boolean){
    if(open===presetsOpen)return;
    presetsOpen=open;
    const saved=store.document.presetsOpen===true;
    if(part===null&&saved!==open)store.submit({kind:'presets-open',open,expected:saved},false);
    cameraTab.setAttribute('aria-selected',String(!open));presetsTab.setAttribute('aria-selected',String(open));
    el('camera-toolbar').hidden=open;el('camera-area').hidden=open;el('sheet-tabs').hidden=open||part!==null;el('pending-status').hidden=open;
    el('search-cameras').hidden=open;el('search-presets').hidden=!open;el('preset-toolbar').hidden=!open;el('preset-area').hidden=!open;el('preset-status').hidden=!open;
    if(open){if(presets)presets.show();else void loadPresets();}
    else {presets?.hide();grid.refresh();update();}
  }
  if(part!==null){el('page-tabs').hidden=true;el('sheet-tabs').hidden=true;}
  cameraTab.addEventListener('click',()=>openPresets(false));
  presetsTab.addEventListener('click',()=>openPresets(true));
  const activeRow=()=>store.document.cameras.find(row=>row.id===active?.rowId)??store.document.cameras[0];
  const rowObservation=(id:string)=>{
    const row=store.document.cameras.find(r=>r.id===id),o=observations[id];
    return row&&o?.host===valueOf(row,'camera-host')?o:undefined;
  };
  const pending=(id:string)=>{const row=store.document.cameras.find(r=>r.id===id),obs=rowObservation(id);return row?fields.filter(f=>!!row.values[f.id]&&!sameValue(f,row.values[f.id],obs?.values[f.id])):[];};
  // What Send all would write now: staged settings on cameras that are online. Offline ones wait.
  const readyToSend=()=>store.document.cameras.reduce((n,r)=>n+(rowObservation(r.id)?.state==='online'?pending(r.id).length:0),0);
  const sendBlocked=()=>!!busy||store.pending.length>0||store.invalid.size>0;
  /** Why a Send button is off, or nothing. `ready` is how many settings it would send. */
  const sendOff=(ready:number,offline='')=>busy==='send'?'Sending settings':busy==='refresh'?'Reading the cameras':store.invalid.size?'Correct the highlighted draft first':store.pending.length?'Saving the plan':offline||(ready?'':'Nothing is waiting for an online camera');
  let grid:Awaited<ReturnType<typeof createCameraGrid>>;
  /**
   * What the status line says of something asked for that the page did not do and that is no failure: a count out of
   * range, cameras Refresh left out because they have no login. No toast says it. It goes with the next change to the plan.
   */
  let aside='',asideEpoch=0;
  const sayAside=(words:string)=>{aside=words;asideEpoch=store.epoch;update();};
  /** The toast for a change that was not kept: one another window made first, or a save the workspace refused. */
  function tellRefusal(reason:string){
    if(changedElsewhere(reason)){
      const drafts=[...store.invalid.values()].filter(draft=>draft.message===reason),draft=drafts.at(-1),row=draft&&store.document.cameras.find(r=>r.id===draft.edit.rowId);
      const setting=draft&&(fieldById.get(draft.edit.columnId)?.label??({'camera-name':'name','camera-host':'Host / IP','camera-username':'Username','camera-password':'Password'} as Record<string,string>)[draft.edit.columnId]??'setting');
      report(drafts.length>1?drafts.length+' cells were changed in another window. What you typed is kept in them: press Enter twice on a cell to save it.':row?cameraLabel(row)+'’s '+setting+' was changed in another window. What you typed is kept in the cell: press Enter twice to save it.':elsewhereWords(reason),'error','Changed in another window');
    } else if(store.errorFrom==='save')report(reason,'error','The plan could not be saved');
  }
  /** After news from a camera: the sheet is redrawn once in the next frame however often this is asked, and the rest now. */
  const redraw=()=>{grid.refreshSoon();update();};
  function update(){
    textControls?.refresh();sheetTabs.refresh();
    // A value a cell would not take is said by the cell and the status line, and by no toast: nothing failed. So is a
    // tab name that cannot be used. A toast says a save failed only when the workspace refused one, and says so when
    // another window changed the same thing first.
    if(store.error!==lastSaveError){lastSaveError=store.error;if(lastSaveError)tellRefusal(lastSaveError);}
    if(aside&&store.epoch!==asideEpoch)aside='';
    const all=store.document.cameras.reduce((n,r)=>n+pending(r.id).length,0);
    const inFlight=store.document.cameras.reduce((n,r)=>{const o=rowObservation(r.id);return n+new Set([...(unsent.get(r.id)??[]).map(entry=>entry.id),...(o?.queued??[]),...(o?.sending??[])]).size;},0);
    // Send all on the toolbar does what the Not sent panel's button does, without opening the panel.
    const sendable=readyToSend(),sendBar=el<HTMLButtonElement>('send-all-bar');
    const sendingNow=busy==='send'&&sendingAll;
    setOff(sendBar,sendOff(sendable),'Send '+sendable+' staged setting'+(sendable===1?'':'s')+' to the cameras that are online');
    setBusy(sendBar,sendingNow);setCount(sendBar,sendable);
    const ready=store.document.cameras.filter(r=>rowObservation(r.id)?.state==='online').length;
    const cameraTotal=store.document.cameras.length;
    showCount(cameraTab,'Cameras',cameraTotal);
    // The header keeps the look the installed module has (owner decision 15): green while any camera is ready, grey
    // while none is, and the words count the cameras and the ready ones, or say offline.
    setText(el('fleet-status'),cameraTotal+' camera'+(cameraTotal===1?'':'s')+(ready?' / '+ready+' ready':' / offline'));
    setTone(el('fleet-status'),ready?'healthy':'off');
    // Hubble draws the status: the dot breathes while the cameras are being read, and is still otherwise, a healthy one
    // included (owner decision 31), so the page needs no look of its own for it.
    el('fleet-status').toggleAttribute('data-busy',busy==='refresh');
    const cameraCount=input('camera-count');if(document.activeElement!==cameraCount)cameraCount.value=String(store.document.cameras.length);
    const refresh=el<HTMLButtonElement>('refresh-camera');
    setOff(refresh,busy==='refresh'?'Reading the cameras':busy==='send'?'Sending settings':store.document.cameras.some(r=>valueOf(r,'camera-host'))?'':'No camera has an address yet');
    setBusy(refresh,busy==='refresh');
    // A setting the camera turned down is not merely waiting: it is counted apart, in words, wherever the count shows.
    const failed=store.document.cameras.reduce((n,r)=>{const o=rowObservation(r.id);return n+(o?.state==='online'?pending(r.id).filter(f=>!!o.errors[f.id]&&!o.sending.includes(f.id)&&!o.queued.includes(f.id)).length:0);},0);
    const pendingCount=el('pending-count');
    setText(pendingCount,failed?all+' · '+failed+' failed':String(all));pendingCount.hidden=all===0;setTone(pendingCount,failed?'failure':'not-sent');
    el('pending-toggle').setAttribute('aria-label',all?'Not sent, '+all+(failed?', '+failed+' failed':''):'Not sent');
    if(!presetsOpen){
      setText(saveStatus,store.error|| (store.pending.length?'Saving':store.invalid.size?'Correct the highlighted draft':aside||'Workspace saved'));
      setTone(saveStatus,store.error||store.invalid.size>0||aside?'failure':'');
    }
    // A change that has not reached its camera is "not sent", and one whose camera is not connected waits for that camera.
    const held=store.document.cameras.filter(r=>rowObservation(r.id)?.state!=='online'&&pending(r.id).length>0),heldCount=held.reduce((n,r)=>n+pending(r.id).length,0);
    const waitingFor=heldCount?' · '+heldCount+' waiting for '+(held.length===1?valueOf(held[0]!,'camera-name')||'a camera':held.length+' cameras'):'';
    setText(pendingStatus,inFlight?inFlight+' sending · '+Math.max(0,all-inFlight)+' not sent':failed?failed+' failed'+(all-failed?' · '+(all-failed)+' not sent':'')+waitingFor:all?all+' change'+(all===1?'':'s')+' not sent'+waitingFor:'Nothing waiting to send');
    setTone(pendingStatus,failed>0&&!inFlight?'failure':all>0?'attention':'');
    // With no camera in the plan the work area says so in place of the sheet.
    el('empty').hidden=cameraTotal>0;el('camera-sheets').hidden=cameraTotal===0;
    if(details.isOpen())renderDetails();
    if(notSent.isOpen())renderPending();
    renderAlerts();
    syncLive();
    for(const control of hubbleControls)control.refresh();
  }
  // Hubble's segmented choices and switches, each mounted in its slot before the toolbar is first shown.
  let hubbleControls:MountedControl[]=[];
  const alertSwitches:[string,keyof AlertChoices][]=[['alert-offline-notification','offlineNotification'],['alert-offline-bounce','offlineBounce'],['alert-online-notification','onlineNotification']];
  function renderAlerts(){
    const on=alertsOn(alertChoices(store.document)),tag=el('alerts-tag');
    setText(tag,on?'On':'Off');setTone(tag,on?'healthy':'off');
  }
  // The three panels lie over the right edge of the work area. Hubble draws them, opens and closes them from their
  // buttons, closes them on Escape and returns focus to the button. One shows at a time, since they share that edge.
  const detailBody=make('div',{id:'detail-content'});
  const details=mountSidePanel({root:el('camera-area'),title:'Setting details',body:detailBody,opener:el('details-toggle'),onError:error=>report(error.message)});
  const pendingSummary=make('p',{'data-hubble-dialog-text':'',id:'pending-summary'}),pendingList=make('div',{'data-hubble-list':'',role:'list','aria-label':'Changes not sent',id:'pending-list'});
  const pendingBody=make('div',{class:'pending-body'}),pendingButtons=make('div',{class:'pending-actions'});
  const cancelAll=make('button',{type:'button',id:'cancel-all','data-hubble-button':'quiet','data-hubble-key':'cancel-all'},'Cancel all');
  const sendAllPanel=make('button',{type:'button',id:'send-all','data-hubble-button':'main','data-hubble-key':'send-all','data-busy-verb':'Sending'},'Send all');
  pendingBody.append(pendingSummary,pendingList);pendingButtons.append(cancelAll,sendAllPanel);
  const notSent=mountSidePanel({root:el('camera-area'),title:'Not sent',body:pendingBody,footer:pendingButtons,opener:el('pending-toggle'),onError:error=>report(error.message)});
  // Alerts: a line for each thing this Mac can do, with Hubble's switch at its start and what the alert says after it.
  const alertsBody=make('div',{class:'alerts-body'});
  {
    const alertRow=(id:string,label:string,example:string)=>{const row=make('div',{'data-hubble-list-row':'',role:'listitem','data-hubble-tip':example}),trail=make('span',{'data-hubble-list-trail':''});trail.append(make('span',{'data-hubble-list-note':''},example));row.append(make('span',{id,'data-label':label}),trail);return row;};
    const list=make('div',{'data-hubble-list':'',role:'list','aria-label':'Alerts'});
    list.append(make('div',{'data-hubble-list-heading':''},'A camera stops answering'),alertRow('alert-offline-notification','Show a notification','“Camera offline: Camera 3”'),alertRow('alert-offline-bounce','Bounce the HubDash Dock icon','Keeps bouncing until you click HubDash'),
      make('div',{'data-hubble-list-heading':''},'A camera answers again'),alertRow('alert-online-notification','Show a notification','“Camera back online: Camera 3”'));
    alertsBody.append(make('p',{'data-hubble-dialog-text':''},'Camera Control can tell you on this Mac when a camera stops answering. Everything here starts off.'),list,
      make('p',{'data-hubble-dialog-text':''},'Only cameras that have answered since Hubble started can alert, so cameras that are off at the start of the day stay quiet. No banner? Set up this Mac in Hubble → Service Settings → Alerts.'));
  }
  const alerts=mountSidePanel({root:el('camera-area'),title:'Alerts',body:alertsBody,opener:el('alerts-toggle'),onError:error=>report(error.message)});
  // Hubble has opened or closed a panel by the time a press on its button reaches here: the page closes the other two and fills it.
  const panels=[[details,'details-toggle',()=>renderDetails()],[notSent,'pending-toggle',()=>renderPending()],[alerts,'alerts-toggle',()=>{}]] as const;
  for(const [panel,toggle,fill]of panels)el(toggle).addEventListener('click',()=>{if(!panel.isOpen())return;for(const [other]of panels)if(other!==panel)other.close();fill();});
  // Built off the page, then only what differs from what is drawn is written.
  function renderDetails(){keepDrawn(detailBody,detailContent());}
  function detailContent(){
    const panel=document.createElement('div'),say=(text:string)=>panel.append(make('p',{'data-hubble-dialog-text':''},text));
    if(!active){say('Select a setting.');return panel;}
    const row=store.document.cameras.find(r=>r.id===active!.rowId),field=fieldById.get(active.columnId);
    if(!row||!field){say('Select a camera setting to see its readback and staged value.');return panel;}
    if(rowObservation(row.id)?.state!=='online'){say('This camera isn’t online.');return panel;}
    const list=make('div',{'data-hubble-list':'',role:'list','aria-label':field.label}),obs=rowObservation(row.id);
    list.append(make('div',{'data-hubble-list-heading':''},field.label));
    for(const [label,value]of [['Camera',cameraLabel(row)],['Last read',obs?.values[field.id]||'Not read'],['Staged',row.values[field.id]||'No change'],['Device test',field.verified?'Write + readback verified':'Not yet verified on this body']]){
      const line=make('div',{'data-hubble-list-row':'',role:'listitem'}),trail=make('span',{'data-hubble-list-trail':''}),note=make('span',{'data-hubble-list-note':''});
      // What the camera reported is text a person copies out.
      note.append(make('span',{class:'copied'},field.kind==='boolean'?(value==='TRUE'?'On':value==='FALSE'?'Off':value!):field.choices.find(c=>c.value===value)?.label??value!));
      trail.append(note);line.append(make('span',{'data-hubble-list-label':''},label!),trail);list.append(line);
    }
    panel.append(list);
    if(obs?.errors[field.id])say(obs.errors[field.id]!);
    say('Availability and allowed values depend on the camera’s current recording mode.');
    return panel;
  }
  const displayValue=(field:Field,value:string)=>field.kind==='boolean'?(value==='TRUE'?'On':'Off'):field.choices.find(c=>c.value===value)?.label??value;
  const groupNodes=new Map<string,{root:HTMLElement;name:HTMLElement;send:HTMLButtonElement;cancel:HTMLButtonElement}>();
  const itemNodes=new Map<string,{root:HTMLElement;setting:HTMLElement;status:HTMLElement;cancel:HTMLButtonElement}>();
  const button=(label:string,kind:'other'|'quiet',key:string,run:()=>void)=>{const node=make('button',{type:'button','data-hubble-button':kind,'data-hubble-key':key},label);node.addEventListener('click',run);return node;};
  const addresses=(rowId:string)=>pending(rowId).map(field=>({rowId,fieldId:field.id}));
  // The list is Hubble's: a heading for each camera that has changes, with its Send and Cancel, and a row for each change.
  function pendingGroup(rowId:string){
    let node=groupNodes.get(rowId);if(node)return node;
    const root=make('div',{'data-hubble-list-heading':'','data-camera-id':rowId}),name=make('span',{class:'pending-name'});
    const send=button('Send','other','send:'+rowId,()=>void sendCameras([rowId])),cancel=button('Cancel','quiet','cancel:'+rowId,()=>cancelSends(addresses(rowId)));
    send.dataset.busyVerb='Sending';
    root.append(name,send,cancel);node={root,name,send,cancel};groupNodes.set(rowId,node);return node;
  }
  function pendingItem(rowId:string,fieldId:string){
    const key=rowId+'/'+fieldId;let node=itemNodes.get(key);if(node)return node;
    const root=make('div',{'data-hubble-list-row':'',role:'listitem','data-camera-id':rowId,'data-setting-id':fieldId}),setting=make('span',{'data-hubble-list-label':''}),trail=make('span',{'data-hubble-list-trail':''}),status=make('span',{'data-hubble-list-note':''});
    const cancel=button('Cancel','quiet','cancel:'+key,()=>cancelSends([{rowId,fieldId}]));
    trail.append(status,cancel);root.append(setting,trail);node={root,setting,status,cancel};itemNodes.set(key,node);return node;
  }
  function renderPending(){
    const list=pendingList,nodes:HTMLElement[]=[],groups=new Set<string>(),items=new Set<string>();
    let total=0,ready=0;
    for(const row of store.document.cameras){
      const waiting=pending(row.id);if(!waiting.length)continue;
      const obs=rowObservation(row.id),isOnline=obs?.state==='online',name=cameraLabel(row);
      total+=waiting.length;if(isOnline)ready+=waiting.length;groups.add(row.id);
      const group=pendingGroup(row.id);nodes.push(group.root);
      setText(group.name,[name,valueOf(row,'camera-host'),isOnline?'Ready':obs?.state==='error'?'Read failed':'Offline'].filter(Boolean).join(' · '));
      const sendingThis=busy==='send'&&!sendingAll&&sendingRows.has(row.id);
      setOff(group.send,sendOff(waiting.length,isOnline?'':(name||'This camera')+(obs?.state==='error'?' could not be read':' is offline')));
      setBusy(group.send,sendingThis);
      group.send.setAttribute('aria-label',(sendingThis?'Sending changes to ':'Send all changes to ')+name);group.cancel.setAttribute('aria-label','Cancel all changes for '+name);
      for(const field of waiting){
        const key=row.id+'/'+field.id,item=pendingItem(row.id,field.id),sending=!!obs?.sending.includes(field.id);
        items.add(key);nodes.push(item.root);
        const queued=!!unsent.get(row.id)?.some(entry=>entry.id===field.id)||!!obs?.queued.includes(field.id),failure=obs?.errors[field.id],current=isOnline?obs?.values[field.id]:undefined;
        const change=field.label+': '+(current?displayValue(field,current):'Not read')+' → '+displayValue(field,row.values[field.id]!);
        const words=sending?'Sending':queued?'Next to send':failure??(isOnline?'':'Waiting for '+name);
        setText(item.setting,change);setText(item.status,words);item.status.hidden=!words;
        // The row is as wide as the panel: the pointer and the keyboard are told the whole of a long change or reason.
        setTip(item.root,words?change+'. '+words:change);
        setTone(item.status,!sending&&!queued&&failure?'failure':'');
        setOff(item.cancel,sending?'This setting is being written now':'');item.cancel.setAttribute('aria-label','Cancel '+field.label+' for '+name);
      }
    }
    for(const [id,node]of groupNodes)if(!groups.has(id)){node.root.remove();groupNodes.delete(id);}
    for(const [key,node]of itemNodes)if(!items.has(key)){node.root.remove();itemNodes.delete(key);}
    nodes.forEach((node,index)=>{if(list.children[index]!==node)list.insertBefore(node,list.children[index]??null);});
    setText(pendingSummary,total?total+' setting'+(total===1?'':'s')+' not sent. '+(autoSendOn(store.document)?'New edits send as you commit them. These stay here until you press Send.':'Nothing goes to a camera until you press Send.'):'Nothing is waiting to send.');
    setBusy(sendAllPanel,busy==='send'&&sendingAll);setCount(sendAllPanel,ready);
    setOff(sendAllPanel,sendOff(ready));
    setOff(cancelAll,total?'':'Nothing to cancel');
  }
  // Cancel takes a change out of the queue and clears it from the plan, as one Undo step.
  // The setting being written at that moment has already gone, so its button is off.
  function cancelSends(items:{rowId:string;fieldId:string}[]){
    const edits:CellEdit[]=[];
    for(const rowId of new Set(items.map(item=>item.rowId))){
      const ids=items.filter(item=>item.rowId===rowId).map(item=>item.fieldId),row=store.document.cameras.find(r=>r.id===rowId),obs=rowObservation(rowId);
      if(unsent.has(rowId))unsent.set(rowId,unsent.get(rowId)!.filter(entry=>!ids.includes(entry.id)));
      if(cameraWork.has(rowId))void client.call('cancel-send',{rowId,fieldIds:ids}).catch(()=>{});
      for(const fieldId of ids)if(row?.values[fieldId]&&!obs?.sending.includes(fieldId))edits.push({rowId,columnId:fieldId,value:'',expected:row.values[fieldId]!});
    }
    if(edits.length)store.submit({kind:'edit',edits});else update();
  }
  // Hubble's form in a dialog. A name or an address that cannot be used stays typed, with the reason under it.
  async function showDialog(){
    let added:string|undefined;
    const given=await promptForm({
      title:'Add camera',submitLabel:'Add camera',busyVerb:'Adding',
      fields:[
        {id:'name',label:'Camera name',value:'Camera '+(store.document.cameras.length+1),required:true,validate:value=>String(value).trim()?null:'Enter a camera name'},
        {id:'host',label:'Host / IP',placeholder:'192.0.2.109',required:true,validate:value=>validHost(String(value).trim())?null:'Enter a hostname or an IPv4 address'},
      ],
      onSubmit(values){
        const rowId=crypto.randomUUID();
        const operation={kind:'add' as const,camera:{id:rowId,values:{'camera-name':String(values.name).trim(),'camera-host':String(values.host).trim()}}};
        // A camera the plan cannot take is said once, in the dialog, which stays open: it is checked before it is asked for.
        applyMutation(store.document,operation);
        if(!store.submit(operation))throw Error(store.error||'The camera could not be added. Try again.');
        added=rowId;
      },
    });
    if(given&&added)grid.select({rowId:added,columnId:'camera-name'});
  }
  // Removing cameras is done at once, with Undo in Hubble's toast.
  const removedTitle=(cameras:readonly Camera[])=>'Removed '+(cameras.length===1?valueOf(cameras[0]!,'camera-name')||'a camera':cameras.length+' cameras');
  grid=await createCameraGrid({
    table:el<HTMLTableElement>('camera-grid'),viewport:el('viewport'),columnEditor:el('column-editor'),search:el('search-cameras'),store,
    observations:()=>observations,onSelect:address=>{active=address;update();},
    zoomControl:el('camera-zoom'),shown:()=>!presetsOpen,
    onRefresh:refreshCamera,
    onEdited:autoSend,
    onRemove:rowId=>{const camera=store.document.cameras.find(r=>r.id===rowId);if(!camera)return;const operation={kind:'remove' as const,camera:clone(camera)};submitWithUndo(store,operation,removedTitle([camera]));},
    onError:report
  });
  // Hubble draws the camera sheet at the plan's text size: a press at once, before the size is saved with the plan, and the
  // saved size at every refresh, after an Undo or a refused save. A plan with no size of its own is at Hubble's.
  textControls=await mountSpreadsheetToolbar({root:el('text-size'),sheet:el<HTMLTableElement>('camera-grid'),textSize:{
    get:()=>store.document.view.textSize??grid.metrics().baseTextSize,
    onChange(textSize){store.submit(viewChange(store.document,{...clone(store.document.view),textSize}));}
  }});
  store.subscribe(update);
  let disposed=false;
  // Every open copy of this page, in any window, follows what the others save.
  const follow=followSaved(store,async()=>await client.call('snapshot') as unknown as Snapshot);
  const stop=client.subscribe(state=>{
    if(disposed||!state||typeof state!=='object'||Array.isArray(state))return;
    const values=(state as any).values;
    if(!values||typeof values!=='object')return;
    adopt(values);
    redraw();
    follow.saw(values.revision);
  });
  const canRead=(row:Camera)=>!!valueOf(row,'camera-host')&&!!valueOf(row,'camera-username')&&!!valueOf(row,'camera-password');
  const readIds=()=>readFieldIds(store.document.view);
  /** Why Refresh left these cameras out, for the status line. */
  const noLogin=(rows:Camera[])=>(rows.length===1?cameraLabel(rows[0]!)+' needs':rows.length+' cameras need')+' a Username and Password to be read';
  const failureOf=(row:Camera,error:unknown)=>cameraLabel(row)+': '+(error instanceof Error?error.message:'Camera operation failed.');
  function refreshCamera(rowId:string){
    const row=store.document.cameras.find(r=>r.id===rowId);if(!row||busy||!valueOf(row,'camera-host'))return;
    if(canRead(row)){void refreshCameras([row]);return;}
    // A camera with no login is not broken: its empty Username and Password cells are red with the reason, and the
    // status line says it. No toast.
    sayAside(noLogin([row]));
    if(loginVisible(store.document.view,'camera-username'))grid.select({rowId,columnId:'camera-username'});
  }
  function finish(messages:string[],title:string){busy='';sendingAll=false;sendingRows.clear();redraw();if(messages.length)report(messages.join(' '),'error',title);}
  // Everything for one camera runs in order. Different cameras run side by side. Jobs handle their own failures.
  const cameraWork=new Map<string,Promise<void>>();
  function onCamera(rowId:string,job:()=>Promise<void>):Promise<void>{
    const run=(cameraWork.get(rowId)??Promise.resolve()).then(job);
    cameraWork.set(rowId,run);
    void run.finally(()=>{if(cameraWork.get(rowId)===run)cameraWork.delete(rowId);});
    return run;
  }
  // A value the camera has confirmed stops being staged, so the sheet goes back to showing what the camera reports.
  function dropConfirmed(rowId:string,verified:readonly {id:string;value:string}[]=[]){
    const row=store.document.cameras.find(r=>r.id===rowId),obs=rowObservation(rowId),open=grid.editing;
    if(!row||obs?.state!=='online')return;
    store.confirm(fields.filter(f=>{
      const value=row.values[f.id];
      // A cell open in Hubble's editor keeps its staged value until the edit is done.
      if(!value||(open?.rowId===rowId&&open.columnId===f.id)||unsent.get(rowId)?.some(entry=>entry.id===f.id))return false;
      return sameValue(f,value,obs.values[f.id])||verified.some(entry=>entry.id===f.id&&entry.value===value);
    }).map(f=>({rowId,columnId:f.id,value:'',expected:row.values[f.id]!})));
  }
  // A camera coming back or a new column is read quietly, without tying up the buttons or popping up a failure.
  async function refreshCameras(rows:Camera[],skipped:Camera[]=[],reason:'pressed'|'background'='pressed',fieldIds=readIds()){
    const quiet=reason!=='pressed';
    if(busy&&!quiet)return;
    if(!quiet){busy='refresh';report('');aside='';update();}
    const messages:string[]=[];
    await Promise.all(rows.map(row=>onCamera(row.id,async()=>{
      try {
        adopt(await client.call('refresh',{rowId:row.id,host:valueOf(row,'camera-host'),fieldIds}) as unknown as {observations?:Observations;sequence?:number});
        dropConfirmed(row.id);
      } catch(error){messages.push(failureOf(row,error));}
      redraw();
    })));
    if(!quiet){finish(messages,'Not every camera was read');const left=skipped.filter(row=>!canRead(row));if(left.length)sayAside(noLogin(left));}
  }
  async function drainSends(rowId:string,messages:string[]){
    await store.whenSaved();
    try {
      for(let waiting=unsent.get(rowId)??[];waiting.length;waiting=unsent.get(rowId)??[]){
        const row=store.document.cameras.find(r=>r.id===rowId);if(!row)break;
        unsent.set(rowId,waiting.slice(16));
        // A save that failed or a newer edit means this is no longer the value to send.
        const batch=waiting.slice(0,16).filter(entry=>row.values[entry.id]===entry.value&&!store.invalid.has(rowId+'/'+entry.id));
        if(!batch.length)continue;
        const reply=await client.call('send',{rowId,host:valueOf(row,'camera-host'),fieldIds:batch.map(entry=>entry.id)}) as unknown as {observations?:Observations;sequence?:number;outcomes?:{fieldId:string;status:string;message?:string}[]};
        adopt(reply);
        for(const outcome of reply.outcomes??[])if(outcome.status==='failed')messages.push(cameraLabel(row)+', '+(fieldById.get(outcome.fieldId)?.label??'Setting')+': '+outcome.message);
        dropConfirmed(rowId,batch.filter(entry=>reply.outcomes?.some(outcome=>outcome.fieldId===entry.id&&outcome.status==='verified')));
        redraw();
      }
    } catch(error){const row=store.document.cameras.find(r=>r.id===rowId);if(row)messages.push(failureOf(row,error));}
    finally{unsent.delete(rowId);}
    redraw();
  }
  function queueSend(rowId:string,entries:{id:string;value:string}[],messages:string[]):Promise<void>{
    unsent.set(rowId,[...(unsent.get(rowId)??[]).filter(entry=>!entries.some(next=>next.id===entry.id)),...entries]);
    return onCamera(rowId,()=>drainSends(rowId,messages));
  }
  async function sendCameras(rowIds:string[],all=false){
    if(busy)return;
    busy='send';sendingAll=all;for(const rowId of rowIds)sendingRows.add(rowId);report('');
    const messages:string[]=[];
    const runs=rowIds.map(rowId=>{const row=store.document.cameras.find(r=>r.id===rowId)!;return queueSend(rowId,pending(rowId).map(f=>({id:f.id,value:row.values[f.id]!})),messages);});
    update();
    await Promise.all(runs);
    finish(messages,'Not every setting was sent');
  }
  // Only the edit just committed goes. Anything staged earlier stays in the list, and Undo never sends.
  function autoSend(edits:CellEdit[]){
    if(!autoSendOn(store.document))return;
    const messages:string[]=[],runs:Promise<void>[]=[];
    for(const rowId of new Set(edits.map(edit=>edit.rowId))){
      const entries=edits.filter(edit=>edit.rowId===rowId&&edit.value&&fieldById.has(edit.columnId)).map(edit=>({id:edit.columnId,value:edit.value}));
      if(entries.length&&rowObservation(rowId)?.state==='online')runs.push(queueSend(rowId,entries,messages));
    }
    if(!runs.length)return;
    update();
    void Promise.all(runs).then(()=>{if(messages.length)report(messages.join(' '),'error','Not every setting was sent');});
  }
  // A standing choice like Live, so Undo leaves it alone.
  function setAutoSend(on:boolean){const expected=autoSendOn(store.document);if(on!==expected)store.submit({kind:'auto-send',autoSend:on,expected},false);}
  // While the page is open and showing: a camera that stops answering goes Offline, and one that answers again is read once.
  // A camera that refused us waits for Refresh, so a wrong password isn't retried every few seconds.
  const watchSeconds=3;
  let watchTimer:ReturnType<typeof setTimeout>|undefined;
  async function watchCameras(){
    if(!document.hidden&&store.document.cameras.some(r=>valueOf(r,'camera-host'))){
      try {
        const before=newestState,reply=await client.call('ping') as unknown as {answered?:string[];observations?:Observations;sequence?:number};
        adopt(reply);
        if(newestState!==before){redraw();}
        // With Live on, the camera worker reads a returning camera itself as it reconnects, so the page doesn't read it a second time.
        const returned=liveOn(store.document)?[]:store.document.cameras.filter(r=>reply.answered?.includes(r.id)&&canRead(r)&&!['online','error'].includes(rowObservation(r.id)?.state??''));
        if(returned.length)await refreshCameras(returned,[],'background');
      } catch { /* The next pass tries again. */ }
    }
    if(!disposed)watchTimer=setTimeout(()=>void watchCameras(),watchSeconds*1000);
  }
  // Live: the camera pushes its changes over a connection the camera worker holds for as long as the saved switch is on,
  // so leaving this page doesn't stop it. While the page is open it waits on the worker, so a push shows straight away.
  type LiveReply={observations?:Observations;sequence?:number};
  function syncLive(){
    const on=liveOn(store.document);
    if(!pageReady||on===following)return;
    following=on;const run=++liveRun;
    if(on)void followLive(run);
  }
  async function followLive(run:number){
    while(run===liveRun&&!disposed){
      try {
        const before=newestState;
        adopt(await client.call('changes',{after:newestState}) as unknown as LiveReply);
        if(newestState!==before){redraw();}
      } catch {await new Promise(resolve=>setTimeout(resolve,1000));}
    }
  }
  // A setting new to this view, ticked in Columns or on another tab, is read straight away, and Live follows it from then on.
  let knownFields=new Set<string>();
  async function readNewFields(fieldIds:string[]){
    const online=store.document.cameras.filter(r=>canRead(r)&&rowObservation(r.id)?.state==='online');
    if(online.length)await refreshCameras(online,[],'background',fieldIds);
  }
  function noticeNewFields(){
    const now=readIds(),added=now.filter(id=>!knownFields.has(id));
    knownFields=new Set(now);
    if(added.length)void readNewFields(added);
  }
  for(const id of ['add-camera','empty-add'])el(id).addEventListener('click',()=>void showDialog().catch(error=>report(error instanceof Error?error.message:String(error))));
  const countInput=input('camera-count');
  countInput.addEventListener('change',()=>{
    const have=store.document.cameras.length;
    try {
      const operation=setCameraCount(store.document,countInput.value===''?NaN:Number(countInput.value),()=>crypto.randomUUID());
      if(!operation)return;
      // Blank rows go quietly. Rows someone filled in go with Undo in the toast.
      if(operation.remove.some(cameraHasData))submitWithUndo(store,operation,removedTitle(operation.remove));else store.submit(operation);
    // A count the plan cannot hold is no failure: the box goes back to what it had and the status line says the range.
    } catch(error){sayAside(error instanceof Error?error.message:String(error));countInput.value=String(have);}
  });
  countInput.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();countInput.blur();}});
  el('refresh-camera').addEventListener('click',()=>{
    const addressed=store.document.cameras.filter(r=>valueOf(r,'camera-host')),ready=addressed.filter(canRead);
    if(ready.length){void refreshCameras(ready,addressed.filter(r=>!canRead(r)));return;}
    const row=activeRow();if(row)refreshCamera(row.id);
  });
  const sendAll=()=>void sendCameras(store.document.cameras.filter(r=>rowObservation(r.id)?.state==='online'&&pending(r.id).length>0).map(r=>r.id),true);
  sendAllPanel.addEventListener('click',sendAll);el('send-all-bar').addEventListener('click',sendAll);
  cancelAll.addEventListener('click',()=>cancelSends(store.document.cameras.flatMap(r=>addresses(r.id))));
  for(const [id,expanded]of [['expand-all',true],['collapse-all',false]] as const)el(id).addEventListener('click',()=>{const view=clone(store.document.view);view.expanded=Object.fromEntries(groups.map(g=>[g.id,expanded]));store.submit(viewChange(store.document,view));});
  // Saved with the plan and not edits, so Undo leaves each of these alone. Opening the page never sends anything by
  // itself: Auto send only sends an edit as it is committed.
  hubbleControls=await Promise.all([
    mountSegmented({root:el('send-mode'),label:'Send',layout:'inline',
      getState:()=>({value:autoSendOn(store.document)?'auto':'manual',options:[{value:'manual',label:'Manual'},{value:'auto',label:'Auto send'}]}),
      onValueChange:value=>setAutoSend(value==='auto')}),
    mountSegmented({root:el('view-orientation'),label:'Cameras in',layout:'inline',
      getState:()=>({value:isFlipped(store.document)?'columns':'rows',options:[{value:'rows',label:'Rows'},{value:'columns',label:'Columns'}]}),
      onValueChange:value=>{const orientation=value as Orientation;if((orientation==='columns')!==isFlipped(store.document))store.submit(setOrientation(store.document,activeSheetId(store.document),orientation));}}),
    mountSwitch({root:el('live-updates'),label:'Live',layout:'inline',getState:()=>({checked:liveOn(store.document)}),
      onCheckedChange:checked=>{const expected=liveOn(store.document);store.submit({kind:'live',live:checked,expected},false);}}),
    ...alertSwitches.map(([id,key])=>{const slot=alertsBody.querySelector<HTMLElement>('#'+id)!;return mountSwitch({root:slot,label:slot.dataset.label??'',layout:'inline',getState:()=>({checked:alertChoices(store.document)[key]}),
      onCheckedChange:checked=>{const expected=alertChoices(store.document);store.submit({kind:'alerts',alerts:{...expected,[key]:checked},expected},false);}});})
  ]);
  pageReady=true;update();
  // Shown once, complete: the toolbars and the header's controls were kept off screen until every control was in its slot.
  delete el('app').dataset.starting;el('loading').hidden=true;
  knownFields=new Set(readIds());store.subscribe(noticeNewFields);
  void watchCameras();
  if(part==='presets'||(part===null&&store.document.presetsOpen===true))openPresets(true);
  else {const first=store.document.cameras[0];if(first)grid.select({rowId:first.id,columnId:'camera-name'});}
  // Loaded behind the Cameras tab, so the Presets tab shows its count and opens at once. The Cameras window has no tab for it.
  if(part===null)setTimeout(()=>void loadPresets(),0);
  window.addEventListener('pagehide',()=>{disposed=true;for(const control of hubbleControls)control.dispose();follow.dispose();clearTimeout(watchTimer);stop();grid.dispose();textControls?.dispose();sheetTabs.dispose();presets?.dispose();for(const [panel]of panels)panel.dispose();attached.dispose();client.dispose();},{once:true});
}catch(error){
  delete el('app').dataset.starting;el('loading').hidden=true;
  // Either way the page says plainly what happened, in the work area, with nothing left on it that does nothing.
  for(const id of ['page-tabs','camera-toolbar','preset-toolbar','preset-area','sheet-tabs','camera-sheets','empty','search-cameras','search-presets','header-actions'])el(id).hidden=true;
  el('camera-area').hidden=false;saveStatus.textContent='';el('pending-status').hidden=true;el('preset-status').hidden=true;
  if(error instanceof PartGone){el('part-gone').hidden=false;el('fleet-status').textContent='Not in this version';el('fleet-status').removeAttribute('data-busy');setTone(el('fleet-status'),'off');}
  else {
    // The page never started: say why, and offer the one thing that can help. Loading the page again starts it afresh.
    el('fleet-status').textContent='Workspace unavailable';el('fleet-status').removeAttribute('data-busy');setTone(el('fleet-status'),'failure');
    el('camera-area').append(el<HTMLTemplateElement>('start-failed-state').content.cloneNode(true));
    el('start-failed-reason').textContent=error instanceof Error&&error.message?error.message:'Camera Control could not start.';
    const retry=el<HTMLButtonElement>('start-retry');
    retry.addEventListener('click',()=>{retry.disabled=true;retry.setAttribute('aria-busy','true');location.reload();},{once:true});
    retry.focus();
  }
}
