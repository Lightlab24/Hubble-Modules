  // `waited` is a send that waited for its controller to connect (sendWhenConnected below).
  // What a send that a device did not take says: which device, which camera or address, why, and for a delete what to
  // do. One card for the whole send: the first row's reason, and how many more.
  function sendFailureWords(kind,deleting,list){
    const {item,error}=list[0],name=device(item.device)?.name||'Its device',why=String(error||'it could not be confirmed').replace(/\.$/,''),more=list.length>1?' And '+(list.length-1)+' more.':'';
    if(kind==='camera'&&deleting)return 'Camera '+item.number+' is still on '+name+': '+why+'. Press Refresh all, then delete it again.'+more;
    return name+' did not take '+(kind==='camera'?'Camera '+item.number:'its address '+plainAddress(item.planned||item.current))+': '+why+'.'+more;
  }
  // `tellCaller`, when given, takes the rows a device did not take ({item,error}) in place of the failure card, for a
  // caller that says how the whole command went itself: one failed delete is one card (the owner's rule, Dec 14, 2026).
  async function sendItems(items,kind,deleting=false,fields=null,waited=false,tellCaller=null){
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
        if(deleting)item.deleting=false;item.result='Error';errors.push({item,error:report.error});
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
    if(errors.length){if(typeof tellCaller==='function')tellCaller(errors);else failureToast(sendFailureWords(kind,deleting,errors));}
    else if(held.size)tellHeld(held);
    remember();
    if(remiChanged){
      try{await remiRefreshSheets();}
      catch(error){console.error('Cyanview:',error);failureToast('The camera was sent, but its REMI copies could not be read again. Press Refresh all.');}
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
