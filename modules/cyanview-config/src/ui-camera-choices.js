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
