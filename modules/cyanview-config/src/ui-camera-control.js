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
