import { applyMutation, blankableFields, blankNoteField, clearedField, clearedFrom, clone, followFrom, inverse, isBlankField, movedUnits, nameField, parseRowId, showSheet, valueOf, type FsDocument, type Mutation, type CellEdit, type Unit } from './model.js';
export interface SaveReceipt { document:FsDocument; revision:string|null }
/** The cell an edit is to: a name kept beside a blank (decision 39), and a blank's mark to follow (decision 45), are its name's cell. */
const cellOf = (edit: CellEdit): string => edit.rowId + '/' + (blankNoteField(edit.columnId) ?? edit.columnId);
/** `refused`: the workspace refused the save, so the same value may be tried again; without it the value itself is not valid. */
export interface InvalidDraft { edit:CellEdit; message:string; refused?:true }
/** `quiet`: a change the page makes by itself, such as a name a unit reports. If it is refused the operator isn't told. */
interface Pending { id:number; operation:Mutation; undoEntry?:Mutation; quiet?:boolean }
export class DraftStore {
  document:FsDocument; base:FsDocument; revision:string|null;
  pending:Pending[]=[]; invalid=new Map<string,InvalidDraft>(); undo:Mutation[]=[]; redo:Mutation[]=[]; error='';
  /**
   * Where `error` comes from. `cell`: a value this copy would not take, so its cells are marked and nothing was sent to be
   * saved. `change`: another change this copy would not make, with nothing sent either. `save`: the workspace refused a save.
   */
  errorFrom:''|'cell'|'change'|'save'='';
  epoch=0;
  /** A save of this copy's was refused and it hasn't heard the plan since, so it may be showing an older one. */
  behind=false;
  /** In a window HubDash opened for one tab of the page: that tab, which this copy shows whichever tab the plan has open. */
  sheet:string|null=null;
  private shownFrom?:FsDocument; private shownDocument?:FsDocument;
  private next=0; private running=false; private listeners=new Set<()=>void>(); private lastEdit=new Map<string,number>(); private saved:(()=>void)[]=[]; private refusals=new Set<()=>void>();
  /**
   * `keptName`: the name to keep beside a blank that Undo or Redo puts back (decisions 39 and 44), given `asked`, the name the
   * step kept (rows.ts, restoredName). Without it the name kept before goes back as it was.
   */
  constructor(initial:SaveReceipt,private save:(operation:Mutation)=>Promise<SaveReceipt>,private keptName?:(unit:Unit,fieldId:string,asked:string)=>string){this.document=clone(initial.document);this.base=clone(initial.document);this.revision=initial.revision;}
  /** The plan as this copy draws it: in a tab's own window, with that tab open (see showSheet). */
  get shown():FsDocument{
    if(this.sheet===null)return this.document;
    if(this.shownFrom!==this.document){this.shownFrom=this.document;this.shownDocument=showSheet(this.document,this.sheet);}
    return this.shownDocument!;
  }
  subscribe(fn:()=>void){this.listeners.add(fn);return()=>this.listeners.delete(fn);}
  /** Called once the saves waiting have all been answered, when one of them was refused. */
  onRefused(fn:()=>void){this.refusals.add(fn);return()=>{this.refusals.delete(fn);};}
  private emit(){for(const fn of this.listeners)fn();}
  submit(operation:Mutation,remember=true,quiet=false):boolean{
    const before=this.document;
    try {
      this.document=applyMutation(before,operation);
      this.epoch++;
      const id=++this.next;
      if(operation.kind==='edit')for(const edit of operation.edits){const key=edit.rowId+'/'+edit.columnId;this.invalid.delete(key);this.lastEdit.set(key,id);}
      let undoEntry:Mutation|undefined;
      if(remember){undoEntry=inverse(before,operation);this.undo.push(undoEntry);this.undo=this.undo.slice(-200);this.redo=[];}
      this.pending.push({id,operation,undoEntry,...(quiet?{quiet}:{})});if(!quiet){this.error='';this.errorFrom='';}this.emit();void this.drain();return true;
    } catch(error) {
      this.error=error instanceof Error?error.message:String(error);this.errorFrom=operation.kind==='edit'?'cell':'change';
      if(operation.kind==='edit')for(const edit of operation.edits)this.invalid.set(edit.rowId+'/'+edit.columnId,{edit,message:this.error});
      this.emit();return false;
    }
  }
  /** Resolves once every save made so far has been answered, whether or not it landed. */
  whenSaved():Promise<void>{return this.pending.length?new Promise(resolve=>this.saved.push(resolve)):Promise.resolve();}
  /**
   * The unit has these values now, so the staged copies are finished with and Undo can no longer restore them. A name kept
   * beside a blank (decision 39, `cleared:` + the field) is part of its name's cell and goes with it.
   */
  confirm(edits:CellEdit[]){
    if(!edits.length||!this.submit({kind:'edit',edits},false,true))return;
    const done=new Set(edits.map(cellOf));
    const without=(list:Mutation[])=>list.flatMap((operation):Mutation[]=>{
      if(operation.kind!=='edit')return [operation];
      const rest=operation.edits.filter(edit=>!done.has(cellOf(edit)));
      return rest.length?[{...operation,edits:rest}]:[];
    });
    this.undo=without(this.undo);this.redo=without(this.redo);
  }
  observe(receipt:SaveReceipt,expectedEpoch=this.epoch){
    if(this.pending.length||expectedEpoch!==this.epoch)return;
    if(receipt.revision===this.revision){if(this.behind){this.behind=false;this.emit();}return;}
    this.base=clone(receipt.document);this.document=clone(receipt.document);this.revision=receipt.revision;this.behind=false;this.emit();
  }
  history(forward:boolean){const from=forward?this.redo:this.undo,to=forward?this.undo:this.redo;const popped=from.pop();if(!popped)return;const op=this.rekept(popped);const reverse=inverse(this.document,op);if(this.submit(op,false))to.push(reverse);else from.push(op);}
  /**
   * Decision 39: a blank that Undo or Redo puts back keeps beside it the unit's own name as it is now, not the one kept when it
   * was first cleared. The unit may have taken a name from this page since, by Send or Auto send, and a name Hubble sent is
   * not a rename on its panel: kept as it was, it would make the blank give way to it at once. Decision 44: unless the name
   * the step takes away was typed here and is still unsent, when the name the step kept goes back, so a rename made outside
   * this page while it was unsent is followed (keptName, rows.ts restoredName).
   * A kept name, and a blank's mark to follow a new unit's first name, are the unit's, not the operator's, and change by
   * themselves after a step is made: the blank put back by an Undo of a sent name keeps the name the unit took, a new
   * operating mode keeps the label the unit has in it, a blank cleared while nothing was known keeps the first name the unit
   * reports, and a marked blank gives way to the new unit's name. So every one a step names is expected as it is now, or the
   * step would be refused as another editor's change.
   * Decision 45: a blank put back with its mark to take a new unit's first name keeps no name, and a step that puts another
   * unit on a row (its Undo or Redo of a new address or the Simulated tick) keeps the names it kept: they are the other unit's. Its Undo puts back each blank the row had before the new address, which the
   * step names by its kept name or mark: if the new unit's name has filled it since, the step empties it again.
   */
  private rekept(operation:Mutation):Mutation{
    if(operation.kind!=='edit')return operation;
    let edits=operation.edits.map(edit=>blankNoteField(edit.columnId)===undefined?edit:{...edit,expected:valueOf(this.document,edit.rowId,edit.columnId)});
    const moved=new Set(movedUnits(this.document,operation.edits).map(unit=>unit.id));
    if(this.keptName)for(const edit of operation.edits){
      const {unitId,channel}=parseRowId(edit.rowId),unit=this.document.units.find(item=>item.id===unitId);
      if(channel!==null||!unit||moved.has(unitId)||!(blankableFields as readonly string[]).includes(edit.columnId)||(edit.columnId==='unit-name'?edit.value!=='':edit.blank!==true))continue;
      // A blank put back marked to take a new unit's first name (decision 45) keeps nothing: that name is still to come.
      if(operation.edits.some(item=>item.rowId===edit.rowId&&item.columnId===followFrom(edit.columnId)&&item.value))continue;
      const key=clearedFrom(edit.columnId),asked=operation.edits.find(item=>item.rowId===edit.rowId&&item.columnId===key)?.value??'';
      const value=this.keptName(unit,edit.columnId,asked),expected=valueOf(this.document,edit.rowId,key);
      // `restore`: the worker keeps the name asked over a name typed and unsent only for a blank put back (backend.ts, keptByWorker).
      edits=[...edits.filter(item=>!(item.rowId===edit.rowId&&item.columnId===key)),...(value||expected?[{rowId:edit.rowId,columnId:key,value,expected,...(value?{restore:true as const}:{})}]:[])];
    }
    for(const unit of this.document.units)if(moved.has(unit.id))for(const fieldId of blankableFields){
      const named=(columnId:string)=>operation.edits.find(item=>item.rowId===unit.id&&item.columnId===columnId);
      if(isBlankField(unit,fieldId)||named(fieldId)||!(named(followFrom(fieldId))||named(clearedFrom(fieldId))?.value))continue;
      const now=(columnId:string)=>valueOf(this.document,unit.id,columnId);
      if(fieldId==='unit-name')edits=[...edits,{rowId:unit.id,columnId:fieldId,value:'',expected:now(fieldId)},...(now(nameField.id)&&!named(nameField.id)?[{rowId:unit.id,columnId:nameField.id,value:'',expected:now(nameField.id)}]:[])];
      else edits=[...edits,{rowId:unit.id,columnId:fieldId,value:'',expected:now(fieldId),blank:true}];
    }
    return {...operation,edits};
  }
  /** A value the unit wouldn't take, caught before it is staged. The typed draft stays in the cell, marked, until it is corrected or discarded. */
  refuse(edit:CellEdit,message:string){this.invalid.set(edit.rowId+'/'+edit.columnId,{edit,message});this.error=message;this.errorFrom='cell';this.emit();}
  discard(rowId:string,columnId:string){this.invalid.delete(rowId+'/'+columnId);this.error='';this.errorFrom='';this.emit();}
  private reject(item:Pending,error:unknown){if(item.quiet)return;const message=error instanceof Error?error.message:String(error);this.error=message;this.errorFrom='save';if(item.undoEntry)this.undo=this.undo.filter(entry=>entry!==item.undoEntry);if(item.operation.kind==='edit')for(const edit of item.operation.edits){if(!edit.value)continue;const key=edit.rowId+'/'+edit.columnId;if(this.lastEdit.get(key)===item.id)this.invalid.set(key,{edit,message,refused:true});}}
  private async drain(){
    if(this.running)return;this.running=true;let refused=false;
    try {
      while(this.pending.length){
        const item=this.pending[0]!;
        // A save that lands comes back with the whole plan as saved, so the copy is up to date again.
        try {const reply=await this.save(item.operation);this.base=clone(reply.document);this.revision=reply.revision;this.behind=false;}
        catch(error){this.reject(item,error);refused=true;this.behind=true;}
        this.pending.shift();
        let projected=clone(this.base);const remaining:Pending[]=[];
        for(const later of this.pending){try{projected=applyMutation(projected,later.operation);remaining.push(later);}catch(error){this.reject(later,error);refused=true;}}
        this.pending=remaining;this.document=projected;this.emit();
      }
    } finally {this.running=false;for(const resolve of this.saved.splice(0))resolve();if(refused)for(const fn of [...this.refusals])fn();}
  }
}

/**
 * Keeps one open copy of the page on the plan as saved, whichever copy or window saved it last. The worker publishes the
 * plan's revision; a copy with no save of its own waiting reads the plan again when it sees one it doesn't hold. A copy
 * whose save was refused reads it again too, without waiting to hear, so its next edit starts from what is saved.
 * A read never replaces an edit made while it was on its way.
 */
export function followSaved(store: DraftStore, read: () => Promise<SaveReceipt>) {
  let request = 0, disposed = false;
  const catchUp = (revision?: unknown) => {
    if (disposed || store.pending.length) return;
    const ask = ++request, epoch = store.epoch;
    void read().then(next => { if (!disposed && ask === request && epoch === store.epoch && (revision === undefined || next.revision === revision)) store.observe(next, epoch); }, () => {});
  };
  const stop = store.onRefused(() => catchUp());
  return {
    saw(revision: unknown) { if (revision !== undefined && revision !== store.revision) catchUp(revision); },
    dispose() { disposed = true; stop(); },
  };
}

/**
 * Saves the name and mode live units report (see reportedEdits), quietly, and never from a plan this copy knows may be older
 * than one another window saved: that edit would only be refused, and taken again, until the copy had caught up. A blank name
 * that gives way to a new name from its unit (decision 39: its kept name goes) is confirmed, as a value the unit has now is:
 * Undo no longer goes back to the blank, or to the name it replaced, which the unit's own name has overtaken.
 */
export function takeReported(store: DraftStore, edits: () => CellEdit[]): void {
  if (store.pending.length || store.behind) return;
  const found = edits(), cell = cellOf;
  const followed = new Set(found.filter(edit => clearedField(edit.columnId) && !edit.value).map(cell));
  // The FS-HDR name's staged System Name goes with it.
  for (const key of [...followed]) if (key.endsWith('/unit-name')) followed.add(key.slice(0, -'unit-name'.length) + nameField.id);
  const rest = found.filter(edit => !followed.has(cell(edit)));
  if (rest.length) store.submit({ kind: 'edit', edits: rest }, false, true);
  store.confirm(found.filter(edit => followed.has(cell(edit))));
}
