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
      if(sequence===saveSequence){persistence='failed';syncSummary();}failureToast(error.message||'Changes could not be saved');});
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
    }catch(error){devices.splice(0);cameras=[];lans=[];renderLans();renderCameras();console.error('Cyanview:',error);failureToast('Cyanview’s configuration could not be read. Close this page and open it again.');}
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
    if(scan.error&&scan.error!==scanErrorSaid)failureToast('Discovery failed on '+scan.range,{detail:scan.error});
    scanErrorSaid=scan.error||'';
  }
  async function startLiveScan(){
    const range=$('scan-range').value==='custom'?$('custom-range').value.trim():$('scan-range').value;
    if(!range)return;
    scanDiscoveries=[];mergeDiscoveries();setButtonBusy(action('scan'),true);action('stop-scan').hidden=false;
    try{await moduleBridge.scan(range,$('discovery-method').value);}catch(error){failureToast('Discovery failed on '+range,{detail:error.message});setButtonBusy(action('scan'),false);action('stop-scan').hidden=true;}
  }
  let scanErrorSaid='';
  async function probeLiveIP(address){
    if(!ipv4(address)){deviceAddNote='Not an IPv4 address. Enter one such as 10.20.101.200.';renderDeviceSheet();return;}
    try{const reply=await moduleBridge.probe(address),candidate=reply.device;manualDiscoveries.set(candidate.serial,candidate);if(!devices.some(item=>item.serial===candidate.serial))selectedResults.add(candidate.id);$('scan-label').textContent='Device lookup complete · '+address;mergeDiscoveries();}
    catch(error){failureToast('No device was found at '+address,{detail:error.message});}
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
    }}catch(error){failureToast(error.message||'The device could not be added');}
    if(count)await restoreCameraChoiceCatalogs();
    addingDiscovered=false;syncFilter();renderResults();renderLans();renderCameras();if(count)toast(count+' devices added');remember();
  }
  async function refreshLive(){
    setButtonBusy(refreshAllButton,true);
    try{const reply=await moduleBridge.refresh();const cleared=clearPendingSends();for(const snapshot of reply.snapshots||[])mergeSnapshot(snapshot);await restoreCameraChoiceCatalogs();renderLans();renderCameras();applyLiveState({observations:reply.observations});const failed=(reply.failed||[]).map(id=>device(id)?.name||id);const clearedText=cleared?' · '+cleared+(cleared===1?' change':' changes')+' not sent cleared':'';(failed.length?failureToast:toast)((failed.length?'Could not read '+(failed.length===1?failed[0]:failed.length+' controllers'):'Settings refreshed')+clearedText);remember();}
    catch(error){failureToast(error.message||'The controllers could not be read');}
    finally{setButtonBusy(refreshAllButton,false);}
  }
