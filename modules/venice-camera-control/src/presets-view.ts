import { ModuleFrontendValueSchema, type connectModuleFrontend } from '@hubble/module-sdk/frontend';
import { mountMenu,type MenuItem } from '@hubble/module-sdk/page-kit';
import { mountSpreadsheetToolbar } from '@hubble/module-sdk/spreadsheet-controls';
import { clone,fieldById,groups,type Field } from './model.js';
import { presetLabel, applyPresetMutation,basePreset,capturedOffers,capturedValues,inversePreset,isBase,knownValues,newRole,nameRowId,offeredChange,planSend,presetById,presetFields,resolvedValues,uniqueName,type PlannedSend,type PresetDocument,type PresetMutation,type SendChoice } from './presets-model.js';
import { Drafts,followSaved,type Receipt } from './draft-store.js';
import { createPresetGrid,type Chosen } from './presets-grid.js';
import type { CameraSummary,Observations,PresetSends } from './backend.js';
import { changedElsewhere,elsewhereWords,setBusy,setCount,setTip,setTone,submitWithUndo,type Report } from './notices.js';

type Client=Awaited<ReturnType<typeof connectModuleFrontend>>;
type Snapshot=Receipt<PresetDocument>&{cameras:CameraSummary[];observations:Observations;sequence?:number;presetSends?:PresetSends};
type Live={observations?:Observations;sequence?:number;presetSends?:PresetSends;cameras?:CameraSummary[];presetsRevision?:string|null};
const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const plural=(n:number,word:string)=>n+' '+word+(n===1?'':'s');
// Text is written only where it differs: writing the same words again replaces the node, which drops a highlight on it.
const setText=(node:Element,value:string)=>{if(node.textContent!==value)node.textContent=value;};
export interface PresetsViewOptions { client:Client; report:Report; onChange:()=>void }
/**
 * The Presets tab of Camera Control: camera roles kept in their own saved document.
 * It shares the page's connection and the worker's camera state, and only follows the worker while it is the open tab.
 */
export async function mountPresetsView({client,report,onChange}:PresetsViewOptions){
  let observations:Observations={},presetSends:PresetSends={},cameras:CameraSummary[]=[],newest=0,shown=false,disposed=false;
  // Cameras read in full while this tab was open, so a setting they don't report really is missing rather than not yet read.
  const fullyRead=new Map<string,string>(),reading=new Set<string>();
  function adopt(next:Live|undefined){
    if(!next)return;
    if(typeof next.sequence==='number'){if(next.sequence<newest)return;newest=next.sequence;}
    if(next.observations)observations=next.observations;
    if(next.presetSends)presetSends=next.presetSends;
    if(next.cameras)cameras=next.cameras;
  }
  const initial=await client.call('presets-snapshot') as unknown as Snapshot;
  adopt(initial);
  const store=new Drafts<PresetDocument,PresetMutation>(initial,async operation=>{
    const reply=await client.call('presets-save',ModuleFrontendValueSchema.parse({operation})) as unknown as Snapshot;
    adopt(reply);return reply;
  },applyPresetMutation,inversePreset);
  const doc=()=>store.document;
  // The Send box. A role is the usual choice; Base works too.
  const chosenPreset=()=>presetById(doc(),doc().send?.presetId)??doc().presets[1]??basePreset(doc());
  const chosenCamera=()=>cameras.find(c=>c.id===doc().send?.cameraId)??cameras.find(c=>c.host);
  const observationOf=(camera?:CameraSummary)=>{const o=camera&&observations[camera.id];return o&&o.host===camera!.host?o:undefined;};
  function plan():PlannedSend|undefined{
    const camera=chosenCamera(),obs=observationOf(camera),preset=chosenPreset();
    if(!camera||obs?.state!=='online')return undefined;
    const planned=planSend(resolvedValues(doc(),preset.id),obs.values,obs.choices);
    // Until the camera has been read in full, a setting it hasn't reported may simply not have been asked for yet.
    if(fullyRead.get(camera.id)!==camera.host)planned.skipped=planned.skipped.filter(entry=>obs.values[entry.id]);
    return planned;
  }
  const chosen=():Chosen=>{const camera=chosenCamera(),preset=chosenPreset(),job=camera?presetSends[camera.id]:undefined;return {presetId:preset.id,camera,observation:observationOf(camera),job:job?.host===camera?.host?job:undefined,plan:plan()};};
  function choices(field:Field){
    // What the module knows comes first, so these are dropdowns with or without a camera.
    const known=knownValues(field.id);
    if(known)return known.map(value=>({value,label:field.choices.find(c=>c.value===value)?.label??(field.kind==='boolean'?(value==='TRUE'?'On':'Off'):value)}));
    const seen=new Map<string,{value:string;label:string}>();
    for(const obs of Object.values(observations))for(const choice of obs.choices[field.id]??[])if(!seen.has(choice.value))seen.set(choice.value,choice);
    return [...seen.values()];
  }
  function setSend(next:SendChoice){const expected=clone(doc().send??{});const merged={...expected,...next};if(JSON.stringify(merged)!==JSON.stringify(expected))store.submit({kind:'send',send:merged,expected},false);}
  const grid=await createPresetGrid({
    table:el<HTMLTableElement>('preset-grid'),viewport:el('preset-viewport'),columnEditor:el('preset-column-editor'),search:el('search-presets'),store,chosen,choices,
    onSelect:()=>{},zoomControl:el('preset-zoom'),shown:()=>shown,onError:report,
    onChoosePreset:presetId=>setSend({presetId}),
    onDuplicate(presetId){const source=presetById(doc(),presetId);if(!source)return;const id=crypto.randomUUID();
      store.submit({kind:'add',preset:{id,name:uniqueName(doc(),presetLabel(doc(),source)+' copy'),values:clone(source.values)},index:doc().presets.indexOf(source)+1});},
    // Removed at once, with Undo in Hubble's toast, as removing a camera is.
    onRemove(presetId){const preset=presetById(doc(),presetId);if(preset&&!isBase(preset))submitWithUndo(store,{kind:'remove',preset:clone(preset),index:doc().presets.indexOf(preset)},'Removed '+preset.name);},
    onRefreshCamera:()=>{const camera=chosenCamera();if(camera)void readCamera(camera,'pressed');}
  });
  // Hubble's text size tool, for the presets sheet: Hubble draws a press at once, then the size is saved with the presets.
  // Presets with no size of their own are at Hubble's.
  const textControls=await mountSpreadsheetToolbar({root:el('preset-text-size'),sheet:el<HTMLTableElement>('preset-grid'),textSize:{
    get:()=>doc().view.textSize??grid.metrics().baseTextSize,
    onChange(textSize){store.submit({kind:'view',view:{...clone(doc().view),textSize},expected:clone(doc().view)});}
  }});
  // What is running, in words for the footer, and which button was pressed for it: only that one reads as busy.
  let busy='',busyFrom:''|'capture'|'send'='';
  function update(){
    onChange();
    if(!shown)return;
    textControls.refresh();
    const preset=chosenPreset(),camera=chosenCamera(),obs=observationOf(camera),job=chosen().job,planned=plan();
    // The two choices in the Send box are Hubble's picker buttons: each shows what is chosen.
    setText(el('pick-preset'),presetLabel(doc(),preset));
    setText(el('pick-camera'),camera?[camera.name,camera.host].filter(Boolean).join(' · '):'Choose camera');
    const send=el<HTMLButtonElement>('preset-send'),stop=el<HTMLButtonElement>('preset-stop'),count=planned?.send.length??0,rolling=obs?.recording==='recording';
    stop.hidden=!job?.running;
    send.disabled=!!busy||!!job?.running||!camera||obs?.state!=='online'||rolling||count===0||store.pending.length>0;
    // While a send runs the button keeps its look and its words: Hubble draws its spinner and the verb. How far the
    // send has got is in the footer.
    setBusy(send,!!job?.running||busyFrom==='send');setCount(send,job?.running?Math.max(0,job.total-job.settled):count);
    setTip(send,job?.running||busyFrom==='send'?'Sending '+preset.name+' to '+(camera?.name??'the camera'):busyFrom==='capture'?busy:store.pending.length?'Saving the presets':!camera?'Choose a camera in the Send box':camera.host&&!camera.login?camera.name+' has no login. Add its Username and Password on the Cameras tab':obs?.state!=='online'?camera.name+' isn’t online':rolling?camera.name+' is rolling':count?'Write '+plural(count,'setting')+' from '+preset.name+' to '+camera.name+', each confirmed by the camera':camera.name+' already matches '+preset.name);
    // One line at the bottom says where the send stands, so nothing in the sheet moves.
    let status='',kind='';
    if(job?.running){status='Sending '+job.name+' to '+camera!.name+': '+job.settled+' of '+job.total+(job.failed.length?' · '+job.failed.length+' failed':'');kind='active';}
    else if(job?.finishedAt&&job.presetId===preset.id&&!job.error&&count===0&&!job.failed.length){status=job.name+' is on '+camera!.name+': '+plural(job.done,'setting')+' confirmed'+(job.skipped.length?' · '+job.skipped.length+' skipped':'');kind='done';}
    else if(job?.finishedAt&&(job.error||job.failed.length)){status=job.name+' → '+camera!.name+': '+job.done+' confirmed'+(job.failed.length?', '+job.failed.length+' failed':'')+(job.skipped.length?', '+job.skipped.length+' skipped':'')+(job.error?' · '+job.error:'');kind='failed';}
    else if(!Object.keys(resolvedValues(doc(),preset.id)).length)status=presetLabel(doc(),preset)+' holds no settings yet. Capture a camera into Base.';
    else if(!camera)status='Choose a camera to compare with '+presetLabel(doc(),preset);
    else if(camera.host&&!camera.login)status=camera.name+' needs a Username and Password. Add them on the Cameras tab.';
    else if(obs?.state!=='online')status=camera.name+(obs?.state==='error'?' couldn’t be read':' isn’t answering');
    else if(rolling)status=camera.name+' is rolling. Send when it stops.';
    else if(planned){status=count?preset.name+' → '+camera.name+': '+plural(count,'setting')+' differ'+(planned.skipped.length?' · '+planned.skipped.length+' can’t be sent':''):camera.name+' matches '+preset.name+(planned.skipped.length?' · '+planned.skipped.length+' can’t be sent':'');kind=count?'pending':'done';}
    // Written only when they change: writing the same words again drops a highlight on them.
    // The line keeps a mark of what it stands for (data-kind), for a check; its tone is what Hubble draws.
    const line=el('preset-status');if(line.textContent!==status)line.textContent=status;line.dataset.kind=kind;setTone(line,kind==='failed'?'failure':kind==='pending'?'attention':'');
    const save=el('save-status'),saveText=store.error||(store.pending.length?'Saving':store.invalid.size?'Correct the highlighted cell':busy||'Workspace saved');
    if(save.textContent!==saveText)save.textContent=saveText;
    setTone(save,store.error||store.invalid.size>0?'failure':'');
    const capture=el<HTMLButtonElement>('preset-capture'),captureOff=busy||(!cameras.length?'Add cameras on the Cameras tab first':cameras.some(c=>c.host)?'':'No camera has an address yet');
    capture.disabled=!!captureOff;setTip(capture,busyFrom==='send'?'Sending a preset':busyFrom==='capture'?'':captureOff||'Read every setting from a camera into Base or a new preset');
    setBusy(capture,busyFrom==='capture');
    // A camera that comes back, or a newly chosen one, is read in full so the comparison covers everything the preset holds.
    if(camera&&obs?.state==='online'&&fullyRead.get(camera.id)!==camera.host&&!reading.has(camera.id))void readCamera(camera,'quiet');
  }
  let lastError='';
  /** The toast for a change that was not kept. A value a cell would not take has none: its cell and the status line say it. */
  function tellRefusal(reason:string){
    if(changedElsewhere(reason)){
      const draft=[...store.invalid.values()].filter(item=>item.message===reason).at(-1),preset=draft&&presetById(doc(),draft.edit.columnId);
      report(draft&&preset?presetLabel(doc(),preset)+'’s '+(draft.edit.rowId===nameRowId?'name':fieldById.get(draft.edit.rowId)?.label??'setting')+' was changed in another window. What you typed is kept in the cell.':elsewhereWords(reason),'error','Changed in another window');
    } else if(store.errorFrom!=='cell')report(reason,'error',store.errorFrom==='save'?'Presets could not be saved':'That change was not made');
  }
  store.subscribe(()=>{if(store.error!==lastError){lastError=store.error;if(lastError&&shown)tellRefusal(lastError);}grid.refresh();update();});
  // After news from a camera: the sheet is redrawn once in the next frame however often this is asked.
  const refresh=()=>{if(shown)grid.refreshSoon();update();};

  // Reading a camera asks for everything a preset can hold, so the comparison and a capture see the whole camera.
  // `chosen`: the camera was picked in the Send box. One with no login, or one that is offline, is not a failure there:
  // the menu row, the Send button's tooltip and the status line say it, and no toast does.
  async function readCamera(camera:CameraSummary,reason:'pressed'|'chosen'|'quiet'):Promise<boolean>{
    if(!camera.host)return false;
    if(!camera.login)return false;
    reading.add(camera.id);
    try {
      const reply=await client.call('refresh',{rowId:camera.id,host:camera.host,fieldIds:presetFields.map(f=>f.id)}) as unknown as Live&{status?:string};
      adopt(reply);
      if(reply.status==='offline'){if(reason==='pressed')report(camera.name+' didn’t answer.');return false;}
      fullyRead.set(camera.id,camera.host);return true;
    } catch(error){if(reason!=='quiet')report(camera.name+': '+(error instanceof Error?error.message:'couldn’t be read.'));return false;}
    finally{reading.delete(camera.id);refresh();}
  }
  async function capture(camera:CameraSummary,into:'base'|'new'){
    if(busy)return;
    busy='Reading '+camera.name;busyFrom='capture';update();
    try {
      if(!await readCamera(camera,'pressed'))return;
      const obs=observationOf(camera);if(obs?.state!=='online'){report(camera.name+' couldn’t be read.');return;}
      const {values,dropped}=capturedValues(obs.values),count=Object.keys(values).length;
      if(!count){report(camera.name+' reported no settings a preset can hold.');return;}
      // The values the camera allows for each setting come with it, so the dropdowns offer only those.
      const offers=capturedOffers(obs.choices,values),lists=Object.keys(offers).length,change=offeredChange(doc(),offers);
      if(into==='base'){const base=basePreset(doc());store.submit({kind:'values',presetId:base.id,values,expected:clone(base.values),...change});}
      else{const id=crypto.randomUUID();store.submit({kind:'add',preset:{id,name:uniqueName(doc(),camera.name),values},index:doc().presets.length,...change});grid.select({rowId:nameRowId,columnId:id});}
      report('Captured '+plural(count,'setting')+(into==='base'?' into Base':' as a new preset')+(lists?', with the values it allows for '+plural(lists,'setting'):'')+(dropped.length?'. '+plural(dropped.length,'setting')+' had values a preset can’t hold yet.':'.'),'info','Captured from '+camera.name);
    } finally {busy='';busyFrom='';refresh();}
  }
  async function sendPreset(){
    const preset=chosenPreset(),camera=chosenCamera();if(!camera||busy)return;
    busy='Checking '+camera.name;busyFrom='send';update();
    try {
      // The worker sends what is saved, so every edit lands first.
      await store.whenSaved();
      adopt(await client.call('send-preset',{presetId:preset.id,rowId:camera.id,host:camera.host}) as unknown as Live);
      fullyRead.set(camera.id,camera.host);
    } catch(error){report(error instanceof Error?error.message:'The preset couldn’t be sent.');}
    finally{busy='';busyFrom='';refresh();}
  }
  // The toolbar's three menus are Hubble's: it opens each from its button, and reads the list again every time.
  const cameraState=(camera:CameraSummary)=>{const obs=observationOf(camera);return !camera.host?'No address':!camera.login?'No login':obs?.state==='online'?(obs.recording==='recording'?'Rolling':'Ready'):obs?.state==='error'?'Read failed':obs?'Offline':'Not read';};
  const noCameras=():MenuItem[]=>[{id:'none',label:'No cameras yet',disabledReason:'Add cameras on the Cameras tab first'}];
  const menus=[
    // Capture: two lines for each camera, the two places its settings can go, with a line between one camera and the next.
    mountMenu({anchor:el('preset-capture'),label:'Capture every setting from',
      items:()=>!cameras.length?noCameras():cameras.flatMap(camera=>{
        const off=!camera.host?camera.name+' has no address':!camera.login?camera.name+' needs a Username and Password':undefined;
        return [
          {id:camera.id+':base',group:camera.id,label:camera.name+' into Base',note:'Replaces '+plural(Object.keys(basePreset(doc()).values).length,'setting'),...(off?{disabledReason:off}:{}),onSelect:()=>void capture(camera,'base')},
          {id:camera.id+':new',group:camera.id,label:camera.name+' as a new preset',note:cameraState(camera),...(off?{disabledReason:off}:{}),onSelect:()=>void capture(camera,'new')},
        ];
      }),onError:error=>report(error.message)}),
    mountMenu({anchor:el('pick-preset'),label:'Send which preset',
      items:()=>doc().presets.map(preset=>({id:preset.id,label:presetLabel(doc(),preset),...(preset.id===chosenPreset().id?{note:'Chosen'}:{}),onSelect:()=>setSend({presetId:preset.id})})),onError:error=>report(error.message)}),
    mountMenu({anchor:el('pick-camera'),label:'Send to which camera',
      items:()=>!cameras.length?noCameras():cameras.map(camera=>({id:camera.id,label:camera.name,note:[camera.host,cameraState(camera),...(camera.id===chosenCamera()?.id?['Chosen']:[])].filter(Boolean).join(' · '),...(camera.host?{}:{disabledReason:'No address'}),onSelect:()=>{setSend({cameraId:camera.id});void readCamera(camera,'chosen');}})),onError:error=>report(error.message)}),
  ];
  el('preset-send').addEventListener('click',()=>void sendPreset());
  el('preset-stop').addEventListener('click',()=>{const camera=chosenCamera();if(camera)void client.call('cancel-preset',{rowId:camera.id}).then(reply=>{adopt(reply as unknown as Live);refresh();}).catch(error=>report(error instanceof Error?error.message:String(error)));});
  el('new-preset').addEventListener('click',()=>{
    const preset=newRole(doc(),crypto.randomUUID());
    if(store.submit({kind:'add',preset,index:doc().presets.length})){setSend({presetId:preset.id});grid.select({rowId:nameRowId,columnId:preset.id});}
  });
  for(const [id,expanded]of [['preset-expand-all',true],['preset-collapse-all',false]] as const)el(id).addEventListener('click',()=>{const view=clone(doc().view);view.expanded=Object.fromEntries(groups.map(g=>[g.id,expanded]));store.submit({kind:'view',view,expected:clone(doc().view)});});

  // Hubble hands state over on its own slow cycle, so while the tab is open it also waits on the worker for each change.
  let following=0;
  // Every open copy of the page, in any window, follows what the others save.
  const followPresets=followSaved(store,async()=>{const next=await client.call('presets-snapshot') as unknown as Snapshot;adopt(next);return next;});
  const stopState=client.subscribe(state=>{
    if(disposed||!state||typeof state!=='object'||Array.isArray(state))return;
    const values=(state as {values?:Live}).values;if(!values||typeof values!=='object')return;
    adopt(values);refresh();
    if(values.presetsRevision)followPresets.saw(values.presetsRevision);
  });
  async function follow(run:number){
    while(!disposed&&shown&&run===following){
      try {const before=newest;adopt(await client.call('changes',{after:newest}) as unknown as Live);if(newest!==before)refresh();}
      catch {await new Promise(resolve=>setTimeout(resolve,1000));}
    }
  }
  el('preset-loading').hidden=true;
  return {
    get count(){return doc().presets.length;},
    get shown(){return shown;},
    show(){
      if(shown)return;shown=true;
      void follow(++following);
      grid.refresh();update();
      const camera=chosenCamera();if(camera)void readCamera(camera,'quiet');
      // The first time the presets are shown the sheet starts on the chosen preset's name, and the keyboard stays where
      // it is: on the tabs, when Presets was opened from them, so Left goes back to Cameras as it does on later visits.
      if(!grid.active)grid.select({rowId:nameRowId,columnId:chosenPreset().id},{focus:false});
    },
    hide(){shown=false;following++;},
    dispose(){disposed=true;following++;followPresets.dispose();stopState();grid.dispose();textControls.dispose();for(const menu of menus)menu.dispose();}
  };
}
