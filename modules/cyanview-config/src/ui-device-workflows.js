  const removedDevices=[];
  // A redraw leaves the element in use where it is. The cell being typed in and the path down to it
  // stay in the page, and everything around them is replaced. Replacing the cell itself made the
  // browser commit its half-typed text, so an unfinished address was refused and cleared, and a
  // name lost the keyboard, whenever a controller reported a change (Nov 17, 2026).
  let redrawing=0;
  function copyAttributes(element,other,skip=[]){
    for(const name of element.getAttributeNames())if(!other.hasAttribute(name)&&!skip.includes(name))element.removeAttribute(name);
    for(const name of other.getAttributeNames())if(!skip.includes(name)&&element.getAttribute(name)!==other.getAttribute(name))element.setAttribute(name,other.getAttribute(name));
  }
  /** Draws markup into host around kept. Returns what kept would have been replaced with, or null when everything was replaced. */
  function redrawAround(host,markup,kept,findTwin){
    // Parsed as the host's own kind of element, so a table's sections survive.
    const next=document.createElement(host.tagName);next.innerHTML=markup;
    const twin=kept&&host.contains(kept)?findTwin(next):null;
    const path=(top,leaf)=>{const nodes=[];for(let node=leaf;node&&node!==top;node=node.parentElement)nodes.unshift(node);return nodes;};
    const from=twin?path(host,kept):[],to=twin?path(next,twin):[];
    if(!twin||from.length!==to.length||from.some((node,index)=>node.tagName!==to[index].tagName)){
      // Removing a focused box makes the browser report it as left; nothing is committed from that.
      redrawing++;try{host.innerHTML=markup;}finally{redrawing--;}
      return null;
    }
    let parent=host,source=next;
    for(const[index,child]of from.entries()){
      const other=to[index];let before=true;
      for(const sibling of[...parent.childNodes])if(sibling!==child)sibling.remove();
      for(const sibling of[...source.childNodes]){if(sibling===other){before=false;continue;}if(before)parent.insertBefore(sibling,child);else parent.append(sibling);}
      if(child!==kept)copyAttributes(child,other);
      parent=child;source=other;
    }
    return twin;
  }
  function deviceBusy(id){return [...cameras,...lans].some(row=>row.device===id&&row.jobs>0);}
  // The Devices tab is the device sheet. The old finder panel stays out of sight: the sheet's toolbar
  // takes its scan controls, and found devices list as rows in the sheet.
  function initializeDeviceWorkflow(){
    const undo=where=>'<button type="button" data-hubble-button="quiet" data-hubble-key="undo-removal:'+where+'" data-action="undo-remove-device" hidden>Undo removal</button>';
    $('scan-bar').insertAdjacentHTML('afterend','<div data-hubble-group data-strip="commands">'+undo('devices')+'</div>');
    root.querySelector('#hc-cameras [data-strip="start"]').insertAdjacentHTML('beforeend',undo('cameras'));
  }
  function syncDeviceControls(){
    root.querySelectorAll('[data-action="undo-remove-device"]').forEach(button=>button.hidden=!removedDevices.length);
    root.querySelectorAll('[data-action="remove-device"]').forEach(button=>button.disabled=deviceBusy(button.dataset.id));
  }
  // The project's cameras are its own, not the device's (asked Dec 4, 2026). Removing a device used to take every camera
  // on it out of Camera Configuration with it, so removing an RCP lost the cameras set up on it. Now a camera of the
  // project's that was on it stays, with no Source, to be given another device. Where its REMI copies went is kept on
  // it (`preset`, ui-blank-devices.js) and goes in again once it has a Source. Its copies on other controllers come from
  // a device that isn't in the project any more, so they are listed under Not set up by Hubble. Nothing is sent.
  const keptOnRemoval=camera=>!importedCamera(camera)&&!camera.foreign&&!camera.leftBehind&&!camera.removeStaged&&!camera.deleting;
  function cameraWithoutDevice(camera,removedId){
    const route=wantedRoute(camera),master=masterOf(route,camera.remiMaster),circles=routeCircles(route,camera.remiMaster);
    // A new id: the worker remembers this one as deleted once the plan is saved without it (repository.ts).
    const row=cameraToAddAgain(camera);
    for(const field of ['routeDraft','moveTo','removeStaged','masterAuto','remiMaster','blankDevice','leftBehind','movedAway','foreign'])delete row[field];
    row.device='';
    setPreset(row,{master:master===removedId?'':master,to:circles.filter(other=>other!==removedId),auto:camera.masterAuto===true});
    // Where it was, so the same box added back brings it back as the project's camera rather than as one Hubble didn't set up.
    // It also says, in its Source, which device it was on (ui-device-swap.js).
    const was=device(removedId);
    row.wasOn={device:removedId,...(camera.elementKey?{key:camera.elementKey}:{}),name:String(was?.name??''),serial:String(was?.serial??'')};
    return row;
  }
  // A device added again: each camera on it that was kept when it was removed, and still has no Source, is that camera
  // again. The kept row gives way to the one the device reports, which isn't listed under Not set up by Hubble.
  // A box taking over a device that isn't here yet asks about the cameras it holds itself (ui-blank-devices.js).
  var reclaimPaused=0;
  function reclaimKeptCameras(id){
    if(reclaimPaused)return;
    for(const row of cameras.filter(camera=>camera.device===''&&camera.wasOn?.device===id&&camera.wasOn.key&&!camera.blankDevice&&!camera.jobs)){
      const back=cameras.find(camera=>camera.device===id&&camera.elementKey===row.wasOn.key&&camera.foreign&&!importedCamera(camera));
      if(!back)continue;
      delete back.foreign;
      cameras=cameras.filter(camera=>camera!==row);
    }
    routeTreeMemo=null;
  }
  const cameraCountText=count=>count===1?'1 camera':count+' cameras';
  // Takes a device off the list and keeps what Undo needs. Says nothing: removing it (below) and taking a box off its
  // name (ui-box-off-name.js) each say their own.
  function dropManagedDevice(id){
    const index=devices.findIndex(d=>d.id===id);if(index<0)return null;
    const d=devices[index],own=cameras.filter(row=>row.device===id),kept=own.filter(keptOnRemoval).map(camera=>({camera,row:cameraWithoutDevice(camera,id)}));
    const entry={device:{...d},index,orderIndex:deviceOrder.indexOf(id),lans:lans.filter(row=>row.device===id),cameras:own,kept,cameraOpen:openControllers.has(id)};
    removedDevices.push(entry);
    devices.splice(index,1);lans=lans.filter(row=>row.device!==id);cameras=[...cameras.filter(row=>row.device!==id),...kept.map(entry=>entry.row)];deviceOrder=deviceOrder.filter(value=>value!==id);openControllers.delete(id);
    routeTreeMemo=null;
    return entry;
  }
  function removeManagedDevice(id){
    if(deviceBusy(id)){toast('Wait for this device’s current send to finish');return;}
    // The project still remembers it as the master, so it is the master again when it is back (Undo, or added again).
    // Until then the Master RCP reads Not set, which the message now says (Dec 12, 2026).
    const wasMaster=masterController()?.id===id;
    const entry=dropManagedDevice(id);if(!entry)return;
    const d=entry.device,kept=entry.kept;
    syncFilter();renderLans();renderCameras();renderResults();syncSummary();remember();
    toast(d.name+' removed from managed list'+(kept.length?' · '+(kept.length===1?'Camera '+kept[0].row.number+' stays':cameraCountText(kept.length)+' stay')+' in the project with no controller':'')+(wasMaster?' · Master RCP is Not set until it is back or you choose another':''),{undo:()=>undoRemovedDevice(id)});
  }
  // Puts a device that was taken off the list back as it was. Says nothing and draws nothing.
  function returnManagedDevice(entry){
    // A camera that was kept goes back on the device, unless it has been given another Source since.
    let back=entry.cameras;
    for(const {camera,row} of entry.kept||[]){
      if(cameras.includes(row)&&row.device===''&&!row.jobs)cameras=cameras.filter(item=>item!==row);
      else back=back.filter(item=>item!==camera);
    }
    devices.splice(Math.min(entry.index,devices.length),0,{...entry.device,online:null});deviceOrder.splice(Math.max(0,entry.orderIndex),0,entry.device.id);lans.push(...entry.lans);cameras.push(...back);
    if(entry.cameraOpen)openControllers.add(entry.device.id);
    routeTreeMemo=null;
  }
  function undoDeviceRemoval(){
    const entry=removedDevices.pop();if(!entry)return;if(device(entry.device.id)){syncSummary();toast('This device is already managed');return;}
    returnManagedDevice(entry);
    syncFilter();renderLans();renderCameras();renderResults();syncSummary();remember();toast('Device restored to managed list');
  }
  root.addEventListener('click',event=>{
    const button=event.target.closest('button');if(!button)return;const id=button.dataset.id;
    switch(button.dataset.action){
      case 'remove-device':removeManagedDevice(id);break;
      case 'undo-remove-device':undoDeviceRemoval();break;
    }
  });
