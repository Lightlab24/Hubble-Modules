import {
  mountSpreadsheetControls,mountSpreadsheetColumnGroup,mountSpreadsheetColumnEditor,mountSpreadsheetSearch,createSpreadsheetContextMenu,mountSpreadsheetResize,keepSpreadsheetRoom,
  spreadsheetLaneCell,SPREADSHEET_LANE_ATTRIBUTES,SHEET_ATTRIBUTES,
  type SpreadsheetAddress,type SpreadsheetCell,type SpreadsheetColumnGroup,type SpreadsheetColumnGroupControls,type SpreadsheetEdit,type SpreadsheetMenuItem
} from '@hubble/module-sdk/spreadsheet-controls';
import { sheetZoom } from './sheet-zoom.js';
import { groups,fieldById,clone,visibleFields,withColumnVisibility,withNoColumns,type View,type Field } from './model.js';
import { presetLabel, nameRowId,holdsRowId,isPresetField,isBase,presetById,presetFields,resolvedValues,roleFieldIds,heldCount,allowedValues,withPresetFolding,presetFolded,type Preset,type PlannedSend,type PresetDocument,type PresetEdit,type PresetMutation } from './presets-model.js';
import type { Drafts } from './draft-store.js';
import { unitLanes } from './unit-lanes.js';
import { emptyDash,freeze,ownHeight,pin,recordingTag,sheetTextSize,unfreeze,unpin } from './ui-grid.js';
import type { CameraSummary,Observation,PresetSend } from './backend.js';

export const cameraColumnId='camera-now';
export interface Chosen { presetId?:string; camera?:CameraSummary; observation?:Observation; job?:PresetSend; plan?:PlannedSend }
export interface PresetGridOptions {
  table:HTMLTableElement; viewport:HTMLElement; columnEditor:HTMLElement;
  /** The header slot for Hubble's search field: Find, Rows or Columns. */
  search?:HTMLElement;
  store:Drafts<PresetDocument,PresetMutation>;
  chosen:()=>Chosen;
  /** The values a setting can take: the module's own list, or what the cameras report. */
  choices:(field:Field)=>{value:string;label:string}[];
  onSelect:(address:SpreadsheetAddress|undefined)=>void;
  /** The empty slot in the preset toolbar where Hubble draws the sheet's zoom control. */
  zoomControl:HTMLElement;
  /** Whether the presets sheet is on screen: its zoom is laid out only once it is. */
  shown:()=>boolean;
  onError:(message:string)=>void;
  onChoosePreset:(presetId:string)=>void;
  onDuplicate:(presetId:string)=>void;
  onRemove:(presetId:string)=>void;
  onRefreshCamera:()=>void;
}
const labelWidthId='setting-names',defaultLabelWidth=220,defaultPresetWidth=150,defaultCameraWidth=230;
const onOff=[{value:'TRUE',label:'On'},{value:'FALSE',label:'Off'}];
const addressKey=(a:SpreadsheetAddress)=>a.rowId+'/'+a.columnId;
// The sheet is drawn again on every change from the chosen camera. These write only where what is drawn differs, so a
// redraw that changes nothing touches nothing, and a highlight, a hover or an animation on a cell survives it.
const setText=(node:Element,value:string)=>{if(node.textContent!==value)node.textContent=value;};
const setAttr=(node:Element,name:string,value:string)=>{if(node.getAttribute(name)!==value)node.setAttribute(name,value);};
const setTitle=(node:HTMLElement,value:string)=>{if(value){if(node.title!==value)node.title=value;}else if(node.hasAttribute('title'))node.removeAttribute('title');};
// What a check reads from a cell. None of them draws anything: Hubble draws each cell's state from getCell.
const cellMarks=['pending','failed','skip','match','held','presetName'] as const;
const recordingLabel:Record<string,string>={recording:'REC',standby:'STBY',starting:'Starting'};
const plural=(count:number,word:string)=>count+' '+word+(count===1?'':'s');
const LANE=SPREADSHEET_LANE_ATTRIBUTES,SHEET=SHEET_ATTRIBUTES,laneGap=12,whole=spreadsheetLaneCell({column:0,columns:1});

// Every address is {rowId: setting (or the name and holds rows), columnId: preset, or the camera column}.
export async function createPresetGrid(options:PresetGridOptions){
  const {table,viewport,store}=options;
  const tracks=table.querySelector('colgroup')!,head=table.createTHead(),body=table.createTBody();
  const labelTrack=document.createElement('col'),columnTracks=new Map<string,HTMLTableColElement>();
  const numberRow=document.createElement('tr'),numberCorner=document.createElement('th'),numberHeads=new Map<string,HTMLTableCellElement>();
  numberCorner.scope='col';numberCorner.className='setting-label';numberCorner.setAttribute(SHEET.corner,'');numberCorner.setAttribute('aria-label','Setting names');
  const rows=new Map<string,HTMLTableRowElement>(),labels=new Map<string,HTMLTableCellElement>(),cells=new Map<string,HTMLTableCellElement>();
  const sections=new Map<string,{row:HTMLTableRowElement;header:HTMLTableCellElement;cameraFiller:HTMLTableCellElement;controls?:SpreadsheetColumnGroupControls}>();
  const providers=new Map<string,{signature:string;provider:(query:string,signal:AbortSignal)=>Promise<{value:string;label:string;group?:string}[]>}>();
  const disposers:{dispose():void}[]=[];
  // Hubble draws this sheet from its marks (the page kit), as lanes, and draws its cells' states. The lanes mark is on the
  // table before anything is mounted in it, so a section's collapse box is a lane's box from its first draw.
  table.setAttribute(LANE.grid,'');
  // As lanes the setting names come first, then each preset is a lane of its own, then the chosen camera stands apart.
  // Each has a header in a row of its own over the names, and a strip under it.
  const lanePart=(tag:'th'|'td',extra='')=>{const cell=document.createElement(tag),slot=document.createElement('div');if(extra)cell.className=extra;cell.append(slot);return {cell,slot};};
  const laneOf=(extra='')=>({head:lanePart('th',extra),foot:lanePart('td',extra)});
  const settingLane=laneOf('setting-label'),cameraLane=laneOf();
  const laneRow=document.createElement('tr'),foot=table.createTFoot(),footRow=foot.insertRow(),laneControls:SpreadsheetColumnGroupControls[]=[];
  const gapTracks=new Map<string,HTMLTableColElement>(),gapCells=new Map<string,HTMLElement>(),laneFillers=new Map<string,HTMLTableCellElement>();
  /** The track of bare sheet before a lane: each preset's, and the camera's. */
  const gapTrack=(laneId:string)=>{let track=gapTracks.get(laneId);if(!track){track=document.createElement('col');track.style.width=laneGap+'px';gapTracks.set(laneId,track);}return track;};
  /** The cell of bare sheet before a lane, in one row. */
  const gap=(rowKey:string,laneId:string,tag:'td'|'th'='td')=>{const id=rowKey+'|'+laneId;let cell=gapCells.get(id);if(!cell){cell=document.createElement(tag);cell.setAttribute(LANE.gap,'');cell.setAttribute('aria-hidden','true');gapCells.set(id,cell);}return cell;};
  /** A section's empty cell in one preset's lane. */
  const laneFiller=(sectionId:string,presetId:string)=>{const id=sectionId+'|'+presetId;let cell=laneFillers.get(id);if(!cell){cell=document.createElement('td');cell.setAttribute('aria-hidden','true');laneFillers.set(id,cell);}return cell;};
  const mark=(cell:HTMLElement,words:string)=>{if(cell.getAttribute(LANE.cell)!==words)cell.setAttribute(LANE.cell,words);};
  let active:SpreadsheetAddress|undefined,disposed=false,zoomRatio=1;
  let typed:{address:SpreadsheetAddress;expected:string;shown:string}|undefined;
  const doc=()=>store.document,view=()=>doc().view;
  const columnIds=()=>[...doc().presets.map(p=>p.id),cameraColumnId];
  // Every setting a preset can hold has a row, whether or not a camera has been read: presets are often set up with the cameras off.
  const allGroups=()=>[...view().order,...groups.map(g=>g.id).filter(id=>!view().order.includes(id))];
  const orderedFields=(groupId:string)=>{const group=groups.find(g=>g.id===groupId)!;return [...(view().fields[groupId]??[]),...group.fields.map(f=>f.id).filter(id=>!view().fields[groupId]?.includes(id))].map(id=>fieldById.get(id)!).filter(f=>isPresetField(f.id));};
  const orderedGroups=()=>allGroups().filter(id=>!view().hiddenGroups?.includes(id));
  const folded=()=>withPresetFolding(view());
  // The search in the header is a view: it is never saved. Columns draws only the settings whose names match, folded
  // away or not. Rows draws only the settings with a matching cell. The Preset and Holds rows always stay.
  let searchIds:ReadonlySet<string>|null=null,searchRows:ReadonlySet<string>|null=null;
  let searchControls:{refresh():void;reveal(address:SpreadsheetAddress):void;state():{query:string}}|undefined,searchRefresh:ReturnType<typeof setTimeout>|undefined,searchDrawing=false;
  // The sheet changed under a live search, as when the chosen camera reports: look again shortly, once. A redraw the
  // search asked for needs no second look.
  const refreshSearchSoon=()=>{if(searchControls&&!searchDrawing&&searchRefresh===undefined)searchRefresh=setTimeout(()=>{
    searchRefresh=undefined;if(disposed||!searchControls)return;
    // With nothing typed there is nothing to look for, only a mark left on a cell that was off the sheet to clear.
    if(!searchControls.state().query.trim()&&!table.querySelector('[data-hubble-search]'))return;
    searchControls.refresh();
  },120);};
  /** Folded sections show their chosen settings, plus anything a role changes, so a role's differences never hide. */
  function unsearchedFields(groupId:string):Field[]{
    const visible=new Set(visibleFields(folded()).map(f=>f.id)),roles=roleFieldIds(doc());
    return orderedFields(groupId).filter(f=>visible.has(f.id)||(roles.has(f.id)&&!view().hidden.includes(f.id)));
  }
  function shownFields(groupId:string):Field[]{
    // A Columns search shows every match that isn't hidden, folded away or not, and nothing else.
    if(searchIds)return orderedFields(groupId).filter(f=>searchIds!.has(f.id)&&!view().hidden.includes(f.id));
    const list=unsearchedFields(groupId);
    return searchRows?list.filter(f=>searchRows!.has(f.id)):list;
  }
  const shownRows=()=>orderedGroups().flatMap(id=>shownFields(id).map(f=>f.id));
  /** The values a setting can take: what the camera allowed when it was captured, else the module's own list or what cameras report now. */
  function choicesOf(field:Field):{value:string;label:string}[]{
    if(field.kind==='boolean'){const offered=doc().offered?.[field.id];return offered?onOff.filter(c=>offered.includes(c.value)):onOff;}
    const offered=doc().offered?.[field.id];
    if(offered?.length)return offered.map(value=>({value,label:field.choices.find(c=>c.value===value)?.label??value}));
    return options.choices(field);
  }
  const label=(field:Field,value:string)=>field.kind==='boolean'?(value==='TRUE'?'On':value==='FALSE'?'Off':value):field.choices.find(c=>c.value===value)?.label??choicesOf(field).find(c=>c.value===value)?.label??value;
  const widthOf=(id:string)=>view().cameraWidths?.[id]??(id===cameraColumnId?defaultCameraWidth:defaultPresetWidth);
  const holdsText=(id:string)=>{const preset=presetById(doc(),id)!,count=heldCount(preset);return isBase(preset)?(count?count+' setting'+(count===1?'':'s'):'Empty'):count+' own';};

  function cameraCell(rowId:string):{text:string;rolling?:boolean;sending?:boolean;marks:Record<string,string>;title:string}{
    const {camera,observation:obs,presetId,job,plan}=options.chosen(),marks:Record<string,string>={};
    if(rowId===nameRowId)return {text:camera?camera.name+' now':'No camera chosen',marks,title:camera?.host??''};
    const online=obs?.state==='online';
    if(rowId===holdsRowId){
      if(!camera)return {text:'',marks,title:''};
      const rolling=online&&obs?.recording==='recording';
      const text=!obs?'Not read':online?(rolling?recordingLabel.recording!:obs.live?'Live':'Ready'):obs.state==='error'?'Read failed':'Offline';
      return {text,rolling,marks,title:obs?.errors['connection-status']??''};
    }
    const field=fieldById.get(rowId);
    if(!field||!camera||!online)return {text:'',marks,title:''};
    const now=obs!.values[rowId]??'',target=presetId?resolvedValues(doc(),presetId)[rowId]??'':'';
    const failed=job?.presetId===presetId?job?.failed.find(f=>f.fieldId===rowId):undefined,skipped=plan?.skipped.find(s=>s.id===rowId);
    const sending=obs!.sending.includes(rowId);
    if(failed){marks.pending='true';marks.failed='true';return {text:label(field,now)+' → '+label(field,target),sending,marks,title:failed.message};}
    // What the camera has now, an arrow, and what the chosen preset would make it.
    if(plan?.send.some(s=>s.id===rowId)){marks.pending='true';return {text:label(field,now)+' → '+label(field,target),sending,marks,title:'Sending '+nameOf(presetId!)+' changes this'};}
    if(skipped&&now){marks.skip='true';return {text:label(field,now)+' · '+label(field,target)+' not offered',sending,marks,title:skipped.reason};}
    if(target&&now)marks.match='true';
    return {text:now?label(field,now):'',sending,marks,title:skipped?.reason??''};
  }
  /** Why a value a preset holds is not one its setting allows, or nothing. A value saved before the setting had a list stays until it is picked again. */
  function wrongValue(preset:Preset,field:Field):string{
    const shown=preset.values[field.id]??(isBase(preset)?undefined:doc().presets[0]!.values[field.id])??'',allowed=allowedValues(doc(),field.id);
    return shown&&allowed&&!allowed.includes(shown)?shown+' isn’t a value '+field.label+' allows. Pick one from the list.':'';
  }
  /**
   * The cell with its state, for Hubble to draw. In the camera's column: a setting the chosen preset would change says
   * Not sent, one the camera turned down or cannot take is marked with the reason, and the connection is a dot and a
   * word. A camera that is rolling keeps the tally's red. In a preset: a refused value, or one its setting does not allow.
   */
  function stated(address:SpreadsheetAddress):SpreadsheetCell|null{
    const cell=cellValue(address);if(!cell)return cell;
    if(address.columnId===cameraColumnId){
      const {camera,observation:obs}=options.chosen();
      if(address.rowId===nameRowId)return camera?{...cell,identifies:true}:cell;
      if(address.rowId===holdsRowId){
        // A camera that is rolling shows Hubble's device tag in the cell, not a status dot.
        if(!camera||!cell.value||(obs?.state==='online'&&obs.recording==='recording'))return cell;
        return {...cell,status:{tone:obs?.state==='online'?'healthy':obs?.state==='error'?'attention':'off',text:cell.value}};
      }
      const shown=cameraCell(address.rowId);
      if(shown.sending)return {...cell,sending:true};
      if(shown.marks.pending)return {...cell,notSent:true,...(shown.marks.failed?{attention:shown.title}:{})};
      return shown.marks.skip?{...cell,attention:shown.title}:cell;
    }
    const invalid=store.invalid.get(addressKey(address)),preset=presetById(doc(),address.columnId);
    // A refused value stays as typed, marked, with the reason, until it is corrected.
    if(invalid)return {...cell,value:invalid.edit.value,invalid:invalid.message};
    if(!preset||address.rowId===holdsRowId)return cell;
    if(address.rowId===nameRowId)return isBase(preset)?{...cell,identifies:true}:cell;
    const field=fieldById.get(address.rowId),wrong=field?wrongValue(preset,field):'';
    if(wrong)return {...cell,invalid:wrong};
    // What a role takes from Base is drawn quieter by Hubble, and the pointer is told where it comes from.
    return field&&!isBase(preset)&&preset.values[field.id]===undefined&&doc().presets[0]!.values[field.id]!==undefined?{...cell,inherited:{from:'Base'}}:cell;
  }
  function cellValue(address:SpreadsheetAddress):SpreadsheetCell|null{
    if(address.columnId===cameraColumnId)return {value:cameraCell(address.rowId).text,readOnly:true};
    const preset=presetById(doc(),address.columnId);if(!preset)return null;
    if(address.rowId===nameRowId)return isBase(preset)?{value:preset.name,readOnly:true}:{value:preset.name};
    if(address.rowId===holdsRowId)return {value:holdsText(preset.id),readOnly:true};
    const field=fieldById.get(address.rowId);if(!field||!isPresetField(field.id))return null;
    const value=preset.values[field.id]??'',list=choicesOf(field);
    if(!list.length)return {value};
    const key=addressKey(address),signature=JSON.stringify(list);
    if(providers.get(key)?.signature!==signature)providers.set(key,{signature,provider:async(query,signal)=>{
      signal.throwIfAborted();const words=query.toLowerCase().split(/\s+/);
      return list.filter(c=>words.every(w=>(c.label+' '+c.value).toLowerCase().includes(w))).map(c=>({...c,group:groups.find(g=>g.id===field.group)!.label}));
    }});
    return {value,choices:providers.get(key)!.provider};
  }
  /** What a setting's cell shows, for Find and Rows: a preset's own or Base's value, or the chosen camera's. */
  function searchText(rowId:string,columnId:string):string{
    if(columnId===cameraColumnId)return cameraCell(rowId).text;
    const preset=presetById(doc(),columnId),field=fieldById.get(rowId);
    if(!preset||!field)return '';
    const invalid=store.invalid.get(addressKey({rowId,columnId}));
    const shown=invalid?.edit.value??preset.values[field.id]??(isBase(preset)?undefined:doc().presets[0]!.values[field.id])??'';
    return shown?label(field,shown):'';
  }
  /** What the preset in a column is called: its name, or its place when the name is blank. */
  const nameOf=(presetId:string)=>{const preset=presetById(doc(),presetId);return preset?presetLabel(doc(),preset):'';};
  /** What a preset holds at an address: what an edit there expects. */
  const held=(address:SpreadsheetAddress)=>{const preset=presetById(doc(),address.columnId);return !preset?'':address.rowId===nameRowId?preset.name:preset.values[address.rowId]??'';};
  function submit(edits:readonly SpreadsheetEdit[],expected?:string):boolean{
    const changes:PresetEdit[]=edits.flatMap(edit=>{
      const preset=presetById(doc(),edit.columnId),cell=cellValue(edit);
      if(!preset||!cell||cell.readOnly||edit.rowId===holdsRowId)return [];
      // A name may be left blank: the preset is then called by its place, "Preset 3" (presetLabel).
      if(edit.rowId===nameRowId)return [{rowId:edit.rowId,columnId:edit.columnId,value:edit.value.trim(),expected:expected??preset.name}];
      return [{rowId:edit.rowId,columnId:edit.columnId,value:edit.value,expected:expected??held(edit)}];
    }).filter(edit=>{
      if(edit.value!==edit.expected)return true;
      // Putting back the value the preset holds is no change to save, but it settles a refused draft the cell shows, as on
      // the Cameras sheet (ui-grid.ts).
      if(store.invalid.has(addressKey(edit)))store.discard(edit.rowId,edit.columnId);
      return false;
    });
    if(!changes.length)return true;
    return store.submit({kind:'edit',edits:changes});
  }
  const controls=await mountSpreadsheetControls({
    // The grid carries data-hubble-sheet (ui/index.html). Hubble owns the editor of a text cell, and draws the sheet at the
    // presets' text size (the toolbar's, presets-view.ts).
    root:table,viewport,extendedEditing:true,workbookEditing:true,cellEditor:true,
    ...(view().textSize===undefined?{}:{textSize:view().textSize}),
    getRows:()=>[nameRowId,holdsRowId,...shownRows()],
    getColumns:()=>[...doc().presets.map(p=>({id:p.id,label:presetLabel(doc(),p),fill:'copy' as const})),{id:cameraColumnId,label:'Camera now',fill:'copy' as const}],
    cellStates:true,
    getCell:address=>stated(address),
    // Hubble's text editor opened on a cell: what the preset held then is what a value typed in it expects.
    onEditStart({address,by}){typed=by==='text'?{address,expected:held(address),shown:cellValue(address)?.value??''}:undefined;},
    onEditEnd(){typed=undefined;},
    onEdit(batch){
      // A value typed in Hubble's editor expects what the preset held when the editor opened. Leaving it unchanged is no
      // edit, except on a cell drawn refused (`invalid`): there Hubble reports Enter or Tab unchanged, so Enter, Enter sends
      // the refused value again, as Try saving again in the cell's menu does.
      const open=batch.source==='text'&&batch.edits.length===1&&typed&&addressKey(typed.address)===addressKey(batch.edits[0]!)?typed:undefined;
      if(batch.source==='text')typed=undefined;
      if(open&&batch.edits[0]!.value===open.shown&&!store.invalid.has(addressKey(open.address)))return;
      // Typing over a refused value replaces it, also with the value the preset already holds. Delete lets go of one too,
      // also on a name, which is not cleared, and on a setting the preset does not hold.
      if(batch.source==='text'||batch.source==='clear')for(const edit of batch.edits)if(store.invalid.has(addressKey(edit)))store.discard(edit.rowId,edit.columnId);
      submit(batch.edits,open?.expected);
    },
    onSelection(address){active=address;options.onSelect(address);},
    onHistory(direction){
      if(active&&store.invalid.has(addressKey(active))){store.discard(active.rowId,active.columnId);return;}
      // Undo or Redo of an edit to a setting Rows hides brings that setting back, so the change shows.
      const forward=direction==='redo',next=(forward?store.redo:store.undo).at(-1);
      store.history(forward);
      if(next?.kind==='edit')for(const edit of next.edits)searchControls?.reveal({rowId:edit.rowId,columnId:edit.columnId});
    },
    onError:error=>options.onError(error.message)
  });disposers.push(controls);
  const drawTextSize=sheetTextSize(controls,view().textSize);
  function layout(next:View){store.submit({kind:'view',view:next,expected:clone(view())});}
  function groupDescriptor(id:string):SpreadsheetColumnGroup{
    const group=groups.find(g=>g.id===id)!;
    return {id,label:group.label,columns:orderedFields(id).map(f=>({id:f.id,label:f.label,fill:'copy'})),expanded:!!view().expanded[id],collapsedColumnIds:(view().collapsed[id]??presetFolded[id]??group.collapsed).filter(isPresetField)};
  }
  for(const group of groups){
    const row=document.createElement('tr'),header=document.createElement('th'),cameraFiller=document.createElement('td'),slot=document.createElement('div');
    row.className='setting-section';header.scope='rowgroup';header.className='setting-group';header.dataset.groupId=group.id;header.append(slot);
    cameraFiller.setAttribute('aria-hidden','true');
    row.append(header);
    const entry:{row:HTMLTableRowElement;header:HTMLTableCellElement;cameraFiller:HTMLTableCellElement;controls?:SpreadsheetColumnGroupControls}={row,header,cameraFiller};sections.set(group.id,entry);
    entry.controls=await mountSpreadsheetColumnGroup({root:slot,getGroup:()=>groupDescriptor(group.id),onChange(next){
      const v=clone(view());v.expanded[group.id]=next.expanded;v.collapsed[group.id]=[...next.collapsedColumnIds];v.fields[group.id]=next.columns.map(c=>c.id);layout(v);
    },onError:error=>options.onError(error.message)});disposers.push(entry.controls);
  }
  /** The lane of setting names. It has nothing to hide, so Hubble gives it no collapse box. */
  function settingDescriptor():SpreadsheetColumnGroup{
    const shown=shownRows().length,total=presetFields.length,count=shown===total?plural(total,'setting'):shown+' of '+plural(total,'setting');
    return {id:'lane-settings',label:'Setting',subLabel:count,columns:[{id:labelWidthId,label:'Setting'}],expanded:true,collapsedColumnIds:[labelWidthId],footer:{text:count+(shown===total?'':' shown')}};
  }
  /** Each preset is a lane of its own: Base holds a whole camera, and a role holds what it changes from Base. */
  function presetDescriptor(id:string):SpreadsheetColumnGroup|undefined{
    const preset=presetById(doc(),id);if(!preset)return undefined;
    const count=heldCount(preset);
    let wrong=0;for(const key of Object.keys(preset.values)){const field=fieldById.get(key);if(field&&wrongValue(preset,field))wrong++;}
    const text=isBase(preset)?(count?plural(count,'setting'):'Empty'):count?plural(count,'own value'):'Same as Base';
    return {id,label:presetLabel(doc(),preset),subLabel:(isBase(preset)?'Whole camera':'Role')+(id===options.chosen().presetId?' · to send':''),columns:[{id,label:presetLabel(doc(),preset)}],expanded:true,collapsedColumnIds:[id],separate:true,
      footer:{text,...(wrong?{warning:plural(wrong,'value')+' to pick again'}:{})}};
  }
  const presetLanes=unitLanes({getGroup:presetDescriptor,onError:message=>options.onError(message)});disposers.push(presetLanes);
  /** The camera chosen in the Send box stands apart: what it reports now, and what the chosen preset would change. */
  function cameraDescriptor():SpreadsheetColumnGroup{
    const {camera,observation:obs,presetId,job,plan}=options.chosen(),preset=presetById(doc(),presetId),state=obs?.state;
    const status=!camera?{tone:'off' as const,text:'None chosen'}:state==='online'?{tone:'healthy' as const}:state==='error'?{tone:'attention' as const,text:'Read failed'}:{tone:'off' as const,text:obs?'Offline':'Not read'};
    const changes=plan?.send.length??0,failed=job?.presetId===presetId?job?.failed.length??0:0,skipped=plan?.skipped.length??0;
    const warning=[...(failed?[failed+' failed']:[]),...(skipped?[skipped+' can’t be sent']:[])].join(' · ');
    return {id:'lane-camera',label:camera?.name||'Camera',...(camera?{subLabel:camera.host||'no address'}:{}),status,columns:[{id:cameraColumnId,label:'Camera now'}],expanded:true,collapsedColumnIds:[cameraColumnId],separate:true,
      footer:{...(plan&&preset?{text:changes?plural(changes,'change')+' not sent':'Matches '+presetLabel(doc(),preset)}:{}),...(warning?{warning}:{})}};
  }
  for(const [lane,getGroup]of [[settingLane,settingDescriptor],[cameraLane,cameraDescriptor]] as const){
    const control=await mountSpreadsheetColumnGroup({root:lane.head.slot,footer:lane.foot.slot,getGroup,onChange(){/* Nothing in these lanes collapses. */},onError:error=>options.onError(error.message)});
    laneControls.push(control);disposers.push(control);
  }
  const hideAllId='hide-all-settings';
  const columnItems=()=>[{id:hideAllId,label:'Hide all settings',visible:groups.some(g=>!view().hiddenGroups?.includes(g.id))},...allGroups().map(id=>{
      const group=groups.find(g=>g.id===id)!,visible=new Set(visibleFields({...folded(),hiddenGroups:[]}).map(f=>f.id));
      return {id,label:group.label,visible:!view().hiddenGroups?.includes(id),fields:orderedFields(id).map(f=>({id:f.id,label:f.label,visible:visible.has(f.id)}))};
    })];
  const columnEditor=await mountSpreadsheetColumnEditor({
    root:options.columnEditor,
    getItems:columnItems,
    onVisibilityChange:(id,visible)=>setVisibility([{id,visible}]),
    onVisibilityChanges:setVisibility
  });disposers.push(columnEditor);
  /** Where the selection goes when the search hides its row: the first setting that shows, in the same column. */
  const shownAddress=():SpreadsheetAddress=>{
    const rowsNow=[nameRowId,holdsRowId,...shownRows()],columnId=active&&columnIds().includes(active.columnId)?active.columnId:columnIds()[0]!;
    return {rowId:active&&rowsNow.includes(active.rowId)?active.rowId:shownRows()[0]??nameRowId,columnId};
  };
  /** Return or Escape in the search: the sheet takes the keyboard, standing on a cell that still shows. */
  const focusGrid=()=>controls.select(shownAddress());
  /** After the search hid or showed rows: a selection on a setting that went away moves to one that shows. */
  const followSelection=()=>{if(active&&active.rowId!==nameRowId&&active.rowId!==holdsRowId&&!shownRows().includes(active.rowId))controls.select(shownAddress(),undefined,{focus:false});};
  const drawForSearch=()=>{searchDrawing=true;try{render();}finally{searchDrawing=false;}followSelection();};
  // What the search looks through: the Columns menu's settings, without its Hide all settings row, which is no setting.
  // A search shows a matching setting that a folded section tucks away, so here a setting can show unless it is hidden.
  const searchItems=()=>allGroups().map(id=>{
    const group=groups.find(g=>g.id===id)!;
    return {id,label:group.label,visible:!view().hiddenGroups?.includes(id),fields:orderedFields(id).map(f=>({id:f.id,label:f.label,visible:!view().hidden.includes(f.id)}))};
  });
  if(options.search){
    const slot=options.search;
    const onColumns=(found:{fieldIds:readonly string[]}|null)=>{searchIds=found&&new Set(found.fieldIds);drawForSearch();};
    {
      // Hubble's search field: Find marks matching cells, Rows keeps the settings with one, Columns keeps the settings
      // whose names match, as the Columns menu lists settings here. It starts on Columns, as this search always has.
      const search=await mountSpreadsheetSearch({
        root:slot,mode:'columns',getItems:searchItems,onColumns,
        grid:()=>table,
        // The Preset and Holds rows name the columns, so they are not searched and always stay.
        getRows:()=>orderedGroups().flatMap(id=>unsearchedFields(id).map(f=>f.id)),
        getColumns:columnIds,
        getText:({rowId,columnId})=>searchText(rowId,columnId),
        onRows(rowIds){searchRows=rowIds&&new Set(rowIds);drawForSearch();},
        onSelect(address){
          // A match on a setting Rows hid after it was worked out, as when the camera reported, comes back.
          if(searchRows&&!searchRows.has(address.rowId))searchControls?.reveal(address);
          controls.select(address,undefined,{focus:false});
        },
        onFocusGrid:focusGrid,
        onError:error=>options.onError(error.message),
      });disposers.push(search);searchControls=search;
    }
  }
  function setVisibility(changes:readonly {id:string;visible:boolean}[]){
    const all=changes.find(change=>change.id===hideAllId);
    if(all){if(all.visible){columnEditor.refresh();return;}layout(withNoColumns(view()));return;}
    layout(withColumnVisibility(folded(),changes));
  }
  const menu=await createSpreadsheetContextMenu({root:table,onError:error=>options.onError(error.message)});disposers.push(menu);
  table.addEventListener('contextmenu',event=>{
    const target=(event.target as Element).closest<HTMLTableCellElement>('td,th');if(!target)return;
    const columnId=target.dataset.columnId,rowId=target.dataset.rowId??target.dataset.settingLabel;
    let items:SpreadsheetMenuItem[]=[],title='';
    if(columnId===cameraColumnId){title=options.chosen().camera?.name??'Camera';items=[{id:'refresh',label:'Refresh camera',disabled:!options.chosen().camera,run:options.onRefreshCamera}];}
    else if(columnId){
      const preset=presetById(doc(),columnId);if(!preset)return;title=presetLabel(doc(),preset);
      const field=rowId?fieldById.get(rowId):undefined,own=field?preset.values[field.id]:undefined;
      // A value of this cell (a setting or the preset's name) that is marked as not saved.
      const draft=rowId?store.invalid.get(rowId+'/'+preset.id):undefined;
      items=[
        {id:'choose',label:'Send this preset',run:()=>options.onChoosePreset(preset.id)},
        // A value the workspace refused is sent again as it is, as Enter, Enter in its cell does.
        ...(rowId&&draft?.refused?[{id:'retry',label:'Try saving again',run:()=>{store.discard(rowId,preset.id);submit([{rowId,columnId:preset.id,value:draft.edit.value}],held({rowId,columnId:preset.id}));}}]:[]),
        ...(rowId&&draft?[{id:'discard',label:'Discard invalid draft',run:()=>store.discard(rowId,preset.id)}]:[]),
        ...(field&&!isBase(preset)?[{id:'inherit',label:'Use Base for '+field.label,disabled:own===undefined,run:()=>{store.submit({kind:'edit',edits:[{rowId:field.id,columnId:preset.id,value:'',expected:own!}]});}}]:[]),
        {id:'duplicate',label:'Duplicate preset',icon:'add',run:()=>options.onDuplicate(preset.id)},
        {separator:true},
        {id:'remove',label:isBase(preset)?'Base can’t be removed':'Remove '+presetLabel(doc(),preset),icon:'delete',danger:true,disabled:isBase(preset),run:()=>options.onRemove(preset.id)}
      ];
    } else if(rowId&&fieldById.has(rowId)){
      const field=fieldById.get(rowId)!;title=field.label;items=[{id:'hide',label:'Hide '+field.label,run:()=>setVisibility([{id:field.id,visible:false}])}];
    }
    if(!items.length)return;
    event.preventDefault();menu.open({x:event.clientX,y:event.clientY,label:title,items});
  });
  const resize=await mountSpreadsheetResize({
    // Hubble draws the text size without scaling the sheet, so a drag on screen is the pinch zoom alone.
    root:table,viewport,getScale:()=>zoomRatio,
    getItems:()=>[
      {id:labelWidthId,label:'setting names',axis:'column' as const,header:numberCorner,size:view().settingLabelWidth??defaultLabelWidth,min:120,max:800},
      ...columnIds().filter(id=>numberHeads.has(id)).map(id=>({id,label:id===cameraColumnId?'camera':nameOf(id)||id,axis:'column' as const,header:numberHeads.get(id)!,size:widthOf(id),min:96,max:800}))
    ],
    onResize(item,size){const next=clone(view());if(item.id===labelWidthId)next.settingLabelWidth=size;else (next.cameraWidths??={})[item.id]=size;layout(next);}
  });disposers.push(resize);
  // Hubble's pan and zoom, with its zoom control in the preset toolbar, kept as the presets sheet's. The sheet is built
  // behind the Cameras tab, so its zoom is laid out when it is first shown.
  // A window shorter than the page keeps the sheet's headings and two rows in the work area, at the zoom the sheet is laid
  // out at (page.css reads --work-area-room).
  const area=viewport.closest<HTMLElement>('.work-area'),room=area?keepSpreadsheetRoom({root:table,area,property:'--work-area-room'}):undefined;if(room)disposers.push(room);
  const zoom=sheetZoom({root:table,viewport,zoomControl:options.zoomControl,onZoom(ratio,laid){zoomRatio=ratio;room?.zoom(laid);controls.refresh();resize.refresh();},onError:error=>options.onError(error instanceof Error?error.message:String(error))});disposers.push(zoom);

  function place(parent:HTMLElement,nodes:HTMLElement[]){for(let i=0;i<nodes.length;i++)if(parent.children[i]!==nodes[i])parent.insertBefore(nodes[i]!,parent.children[i]??null);while(parent.children.length>nodes.length)parent.lastElementChild!.remove();}
  function rowFor(id:string){let row=rows.get(id);if(!row){row=document.createElement('tr');row.dataset.settingId=id;rows.set(id,row);}return row;}
  function labelFor(id:string,text:string){let th=labels.get(id);if(!th){th=document.createElement('th');th.scope='row';th.className='setting-label';th.setAttribute(SHEET.columnHeading,'');th.dataset.settingLabel=id;labels.set(id,th);}if(th.textContent!==text)th.textContent=text;return th;}
  function cellFor(rowId:string,columnId:string){
    const key=rowId+'/'+columnId;let cell=cells.get(key);
    if(!cell){cell=document.createElement('td');cell.setAttribute('role','gridcell');cell.dataset.rowId=rowId;cell.dataset.columnId=columnId;cell.dataset.hubbleRow=rowId;cell.dataset.hubbleColumn=columnId;cells.set(key,cell);}
    return cell;
  }
  function paint(cell:HTMLTableCellElement,address:SpreadsheetAddress){
    const invalid=store.invalid.get(addressKey(address)),value=cellValue(address);
    // What the cell is to carry is worked out first, then written where it differs.
    const marks:Partial<Record<typeof cellMarks[number],string>>={};
    let text='',title='',rolling=false,dash=false;
    if(address.columnId===cameraColumnId){
      const shown=cameraCell(address.rowId);
      Object.assign(marks,shown.marks);title=shown.title;text=shown.text;rolling=!!shown.rolling;
      dash=!shown.text;
    } else {
      const preset=presetById(doc(),address.columnId)!;
      if(address.rowId===nameRowId){marks.presetName=preset.id;text=invalid?.edit.value??preset.name;title=invalid?.message??(isBase(preset)?'Base holds a whole camera. Every other preset starts from it.':'');}
      else if(address.rowId===holdsRowId)text=holdsText(preset.id);
      else {
        const field=fieldById.get(address.rowId)!,own=preset.values[field.id],inherited=isBase(preset)?undefined:doc().presets[0]!.values[field.id];
        const shown=invalid?.edit.value??own??inherited??'';
        marks.held=invalid||own!==undefined?(isBase(preset)?'base':'own'):inherited!==undefined?'inherited':'';
        text=shown?label(field,shown):'';
        // A value saved before the setting had a list, like a typed ND of "F", stays but is marked until it is picked again.
        const wrong=invalid?'':wrongValue(preset,field);
        title=invalid?.message??(wrong?wrong:own===undefined&&inherited!==undefined?'From Base. Pick a value to give '+presetLabel(doc(),preset)+' its own.':field.note);
        dash=!text;
      }
    }
    setAttr(cell,'aria-readonly',String(!value||!!value.readOnly));
    if(invalid)setAttr(cell,'aria-invalid','true');else if(cell.hasAttribute('aria-invalid'))cell.removeAttribute('aria-invalid');
    for(const mark of cellMarks){const want=marks[mark];if(cell.dataset[mark]===want)continue;if(want===undefined)delete cell.dataset[mark];else cell.dataset[mark]=want;}
    setTitle(cell,title);
    // A camera that is rolling says so in Hubble's device tag, and a cell with no value holds Hubble's dash.
    if(rolling){if(!cell.firstElementChild?.hasAttribute('data-hubble-tag'))cell.replaceChildren(recordingTag());}
    else if(dash)emptyDash(cell);
    else if(cell.firstElementChild)cell.textContent=text;else setText(cell,text);
  }
  let queued=0;
  /** For news from the cameras, which can come many times a second: one redraw in the next frame, however many asked. */
  function renderSoon(){if(!queued&&!disposed)queued=requestAnimationFrame(()=>{queued=0;render();});}
  function render(){
    if(disposed)return;
    if(queued){cancelAnimationFrame(queued);queued=0;}
    if(options.shown())void zoom.show('presets');
    drawTextSize(view().textSize);
    const columns=columnIds(),presets=doc().presets;
    // Tracks and the number row.
    for(const id of [...columnTracks.keys()])if(!columns.includes(id)){columnTracks.get(id)!.remove();columnTracks.delete(id);numberHeads.get(id)?.remove();numberHeads.delete(id);for(const [key,cell]of cells)if(key.endsWith('/'+id)){cell.remove();cells.delete(key);}}
    for(const id of columns){
      if(!columnTracks.has(id))columnTracks.set(id,document.createElement('col'));
      if(!numberHeads.has(id)){const th=document.createElement('th');th.scope='col';th.setAttribute(SHEET.rowNumber,'');th.dataset.columnId=id;numberHeads.set(id,th);}
    }
    const labelWidth=view().settingLabelWidth??defaultLabelWidth,presetIds=presets.map(p=>p.id);
    /** A row's cells in order. As lanes, a gap of bare sheet stands before each preset and before the camera. */
    const across=(first:HTMLElement,inPresets:HTMLElement[],camera:HTMLElement,key:string,tag:'td'|'th'='td')=>{
      return [first,...inPresets.flatMap((cell,index)=>[gap(key,presetIds[index]!,tag),cell]),gap(key,cameraColumnId,tag),camera];
    };
    const cameraTrack=columnTracks.get(cameraColumnId)!;
    place(tracks,[labelTrack,...presetIds.flatMap(id=>[gapTrack(id),columnTracks.get(id)!]),gapTrack(cameraColumnId),cameraTrack]);
    labelTrack.style.width=labelWidth+'px';let width=labelWidth+(presetIds.length+1)*laneGap;
    for(const id of columns){const w=widthOf(id);columnTracks.get(id)!.style.width=w+'px';width+=w;}
    table.style.width=width+'px';
    place(numberRow,across(numberCorner,presetIds.map(id=>numberHeads.get(id)!),numberHeads.get(cameraColumnId)!,'numbers','th'));
    columns.forEach((id,index)=>{const th=numberHeads.get(id)!;setText(th,id===cameraColumnId?'Camera':String(index+1));setAttr(th,'aria-label',id===cameraColumnId?'Camera now':presetLabel(doc(),presets[index]!));});
    // Where each cell is in its lane, for Hubble to draw the planes and their corners.
    const markRow=(first:HTMLElement,inPresets:HTMLElement[],camera:HTMLElement)=>{mark(first,whole);for(const cell of inPresets)mark(cell,whole);mark(camera,whole);};
    // A preset that has gone takes its lane, its gaps and its section cells with it.
    presetLanes.keep(presetIds);
    for(const map of [gapCells,laneFillers])for(const [key,cell]of map){const owner=key.slice(key.lastIndexOf('|')+1);if(owner!==cameraColumnId&&!presetIds.includes(owner)){cell.remove();map.delete(key);}}
    for(const [id,track]of gapTracks)if(id!==cameraColumnId&&!presetIds.includes(id)){track.remove();gapTracks.delete(id);}
    {
      const top=spreadsheetLaneCell({column:0,columns:1,top:true}),bottom=spreadsheetLaneCell({column:0,columns:1,bottom:true});
      place(laneRow,across(settingLane.head.cell,presetIds.map(id=>presetLanes.head(id)),cameraLane.head.cell,'lanes','th'));
      place(footRow,across(settingLane.foot.cell,presetIds.map(id=>presetLanes.foot(id)),cameraLane.foot.cell,'foot'));
      for(const part of [settingLane,cameraLane]){mark(part.head.cell,top);mark(part.foot.cell,bottom);}
      for(const id of presetIds){mark(presetLanes.head(id),top);mark(presetLanes.foot(id),bottom);}
      for(const control of laneControls)control.refresh();presetLanes.refresh();
    }
    // Names and what each holds stay at the top as the sheet scrolls.
    const headRows=[nameRowId,holdsRowId].map(id=>{
      const row=rowFor(id),label=labelFor(id,id===nameRowId?'Preset':'Holds'),rowCells=columns.map(c=>cellFor(id,c));
      place(row,across(label,rowCells.slice(0,-1),rowCells.at(-1)!,id,'th'));markRow(label,rowCells.slice(0,-1),rowCells.at(-1)!);return row;
    });
    const stuck=[numberRow,laneRow,...headRows];
    place(head,stuck);
    const bodyRows:HTMLElement[]=[];
    for(const id of orderedGroups()){
      // While searching, a section with nothing to show stays off the sheet.
      if((searchIds||searchRows)&&!shownFields(id).length)continue;
      const section=sections.get(id)!;bodyRows.push(section.row);
      {const fillers=presetIds.map(presetId=>laneFiller(id,presetId));place(section.row,across(section.header,fillers,section.cameraFiller,'section:'+id));markRow(section.header,fillers,section.cameraFiller);}
      for(const field of shownFields(id)){
        const row=rowFor(field.id),label=labelFor(field.id,field.label),rowCells=columns.map(c=>cellFor(field.id,c));
        place(row,across(label,rowCells.slice(0,-1),rowCells.at(-1)!,field.id));markRow(label,rowCells.slice(0,-1),rowCells.at(-1)!);
        row.style.height=ownHeight(view().settingHeights?.[field.id]);bodyRows.push(row);
      }
    }
    place(body,bodyRows);
    // Hubble draws a section's collapse box by where it stands, so each is redrawn once its row is in the lane.
    for(const row of bodyRows)if(row.classList.contains('setting-section'))sections.get((row.firstElementChild as HTMLElement).dataset.groupId!)?.controls?.refresh();
    for(const row of [...headRows,...bodyRows])for(const cell of (row as HTMLTableRowElement).cells)if(cell.tagName==='TD'&&cell.dataset.rowId)paint(cell as HTMLTableCellElement,{rowId:cell.dataset.rowId,columnId:cell.dataset.columnId!});
    // The rows above stay at the top as the sheet scrolls, and the setting names stay at the left.
    let top=0;
    for(const row of stuck){for(const cell of row.cells){pin(cell,top);if(cell.classList.contains('setting-label'))freeze(cell,0);else unfreeze(cell);}top+=row.offsetHeight;}
    for(const row of bodyRows)for(const cell of (row as HTMLTableRowElement).cells){unpin(cell);if(cell.classList.contains('setting-label')||cell.classList.contains('setting-group'))freeze(cell,0);else unfreeze(cell);}
    freeze(settingLane.foot.cell,0);
    controls.refresh();resize.refresh();columnEditor.refresh();refreshSearchSoon();
  }
  const unsubscribe=store.subscribe(render);
  render();
  return {
    refresh:render,refreshSoon:renderSoon,
    /** `focus: false` chooses the cell without taking the keyboard from where it is. */
    select:(address:SpreadsheetAddress,options?:{focus?:boolean})=>controls.select(address,undefined,options),
    get active(){return active;},
    /** The sheet's sizes at its text size, for the toolbar's Hubble size when the presets have none. */
    metrics:()=>controls.metrics(),
    dispose(){disposed=true;clearTimeout(searchRefresh);cancelAnimationFrame(queued);unsubscribe();for(const item of disposers.reverse())item.dispose();}
  };
}
