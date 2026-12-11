import { mountSpreadsheetColumnGroup,type SpreadsheetColumnGroup,type SpreadsheetColumnGroupControls } from '@hubble/module-sdk/spreadsheet-controls';

interface Lane { head:HTMLTableCellElement; foot:HTMLTableCellElement; controls?:SpreadsheetColumnGroupControls; gone:boolean; last?:SpreadsheetColumnGroup }

/**
 * A lane for each unit on a sheet, such as each camera or each preset, which come and go with the plan. A lane's
 * header and strip cells are made at once, so the sheet lays out in the pass that added the unit; Hubble draws
 * the name, dot and words in them as soon as its column group has mounted.
 */
export function unitLanes(options:{getGroup:(id:string)=>SpreadsheetColumnGroup|undefined;onError:(message:string)=>void}){
  const lanes=new Map<string,Lane>();
  const part=<K extends 'th'|'td'>(tag:K,kind:string)=>{const cell=document.createElement(tag),slot=document.createElement('div');cell.className=kind;cell.append(slot);return {cell,slot};};
  function lane(id:string):Lane{
    const known=lanes.get(id);if(known)return known;
    const head=part('th','lane-head'),foot=part('td','lane-foot');head.cell.scope='colgroup';
    const made:Lane={head:head.cell,foot:foot.cell,gone:false};lanes.set(id,made);
    // A unit just removed can still be asked for once before its lane goes: it keeps what it last said.
    const getGroup=():SpreadsheetColumnGroup=>{const group=options.getGroup(id);if(group)made.last=group;return made.last??{id,label:'',columns:[{id,label:''}],expanded:true,collapsedColumnIds:[id],separate:true};};
    void mountSpreadsheetColumnGroup({root:head.slot,footer:foot.slot,getGroup,onChange(){/* A unit's lane has nothing to collapse. */},onError:error=>options.onError(error.message)})
      .then(controls=>{if(made.gone)controls.dispose();else {made.controls=controls;controls.refresh();}},error=>options.onError(error instanceof Error?error.message:String(error)));
    return made;
  }
  function keep(ids:readonly string[]){
    const wanted=new Set(ids);
    for(const [id,entry]of lanes)if(!wanted.has(id)){entry.gone=true;entry.controls?.dispose();entry.head.remove();entry.foot.remove();lanes.delete(id);}
  }
  return {
    head:(id:string)=>lane(id).head,
    foot:(id:string)=>lane(id).foot,
    keep,
    refresh(){for(const entry of lanes.values())entry.controls?.refresh();},
    dispose(){keep([]);},
  };
}
