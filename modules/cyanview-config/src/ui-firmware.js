  // Firmware: one SWU file goes to the RIOs, RCPs or Gateways chosen with it, and they all install at the same time.
  // A device that the file can't be for is never offered a checkbox; the backend refuses it again.
  // The file goes to the worker in parts of 180,000 bytes, six at a time. The first part names the package, so the devices
  // are listed, and their own update pages read, while the rest is sent; Install waits until all of it has arrived.
  const firmwarePartBytes=180000,firmwareLanes=6;
  const firmware={file:null,pkg:null,targets:[],selected:new Set(),touched:new Set(),error:'',summary:'',sending:false,sent:0,drawn:0,job:null,timer:null,confirming:false,confirmTimer:null};
  const firmwareApi={begin:value=>moduleBridge.firmwareBegin(value),part:value=>moduleBridge.firmwarePart(value),targets:value=>moduleBridge.firmwareTargets(value),commit:value=>moduleBridge.firmwareCommit(value),install:value=>moduleBridge.firmwareInstall(value),status:value=>moduleBridge.firmwareStatus(value)};
  // Devices are named by the kind the file is for: RIOs, RCPs or Gateways.
  const firmwareKind=()=>firmware.pkg&&['RIO','RCP','Gateway'].includes(firmware.pkg.kind)?firmware.pkg.kind:'device';
  const firmwareCount=n=>n+' '+firmwareKind()+(n===1?'':'s');
  /** One part of the file as base64, read and encoded by the browser itself. */
  function firmwareRead(file,index){
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>{const url=String(reader.result||'');resolve(url.slice(url.indexOf(',')+1));};
      reader.onerror=()=>reject(reader.error||new Error('The file could not be read. Choose it again.'));
      reader.readAsDataURL(file.slice(index*firmwarePartBytes,(index+1)*firmwarePartBytes));
    });
  }
  // Progress changes only the summary, at most ten times a second, so the rows and their ticks are never redrawn under a click.
  function firmwareShowProgress(force){
    const now=performance.now();
    if(!force&&now-firmware.drawn<100)return;
    firmware.drawn=now;
    const size=firmware.file?firmware.file.size:0;
    firmware.summary='Sending file, '+(size?Math.floor(firmware.sent/size*100):0)+'%';
    const summary=root.querySelector('#hc-firmware [data-role="fw-summary"]');
    if(summary)summary.textContent=firmware.summary;
  }
  // Parts after the first, several in flight at once. Each goes to its own place in the worker's copy, so their order doesn't matter.
  async function firmwareSend(file,id){
    const count=Math.ceil(file.size/firmwarePartBytes);
    let next=1,failure=null;
    const lane=async()=>{
      while(!failure&&next<count){
        const index=next++;
        try{
          const text=await firmwareRead(file,index);
          if(failure)return;
          await firmwareApi.part({id,index,text});
          firmware.sent+=Math.min(firmwarePartBytes,file.size-index*firmwarePartBytes);
          firmwareShowProgress(false);
        }catch(error){failure=failure||error;}
      }
    };
    await Promise.all(Array.from({length:Math.min(firmwareLanes,Math.max(0,count-1))},lane));
    if(failure)throw failure;
  }
  // A new list keeps any tick the operator changed; the rest start as the worker suggests.
  function firmwareTargets(targets){
    if(!Array.isArray(targets))return;
    firmware.targets=targets;
    firmware.selected=new Set(targets.filter(target=>target.selectable&&(firmware.touched.has(target.deviceId)?firmware.selected.has(target.deviceId):target.checked)).map(target=>target.deviceId));
  }
  async function firmwareChoose(file){
    if(!file)return;
    firmware.file=file;firmware.pkg=null;firmware.targets=[];firmware.selected=new Set();firmware.touched=new Set();firmware.error='';firmware.confirming=false;firmware.sending=true;firmware.sent=0;firmware.job=null;
    firmware.summary='Reading file';renderFirmware();
    try{
      if(!file.size)throw new Error('This file is empty. Choose the file that came from Cyanview.');
      const begun=await firmwareApi.begin({fileName:file.name,size:file.size,partBytes:firmwarePartBytes,text:await firmwareRead(file,0)});
      firmware.pkg=begun.package;firmwareTargets(begun.targets);
      if(!begun.id){firmware.summary='This file can’t be sent';}
      else{
        firmware.sent=Math.min(firmwarePartBytes,file.size);firmwareShowProgress(true);renderFirmware();
        // Each device's own update page is read while the rest of the file goes. The commit brings the same list if this fails.
        firmwareApi.targets({packageId:begun.package.id}).then(targets=>{if(firmware.file===file&&firmware.sending){firmwareTargets(targets);renderFirmware();}},()=>undefined);
        await firmwareSend(file,begun.id);
        firmware.summary='Checking the file';renderFirmware();
        const result=await firmwareApi.commit({id:begun.id,fileName:file.name});
        firmware.pkg=result.package;firmwareTargets(result.targets);
        firmware.summary=result.package.problems.length?'This file can’t be sent':'Choose the '+firmwareKind()+'s to update';
      }
    }catch(error){firmware.error=String(error&&error.message||error);firmware.summary='';}
    firmware.sending=false;renderFirmware();
  }
  function firmwareSelect(deviceId,checked){
    const target=firmware.targets.find(item=>item.deviceId===deviceId);
    if(!target||!target.selectable||firmware.job)return;
    if(checked)firmware.selected.add(deviceId);else firmware.selected.delete(deviceId);
    firmware.touched.add(deviceId);
    firmware.confirming=false;renderFirmware();
  }
  async function firmwarePoll(){
    if(!firmware.job)return;
    const status=await firmwareApi.status({jobId:firmware.job.id});
    if(!status)return;
    firmware.job=status;
    if(status.state==='done'){clearInterval(firmware.timer);firmware.timer=null;firmware.summary='Updates finished';}
    renderFirmware();
  }
  async function firmwareInstall(){
    const ids=[...firmware.selected];
    if(!ids.length||firmware.job||firmware.sending||!firmware.pkg||!firmware.pkg.ready)return;
    // Hubble's own question first, naming the device, or how many restart; Cancel sends nothing.
    // A Gateway carries cameras besides its own: REMI cameras reach their RCPs through it, and they drop while it restarts.
    const one=ids.length===1?(firmware.targets.find(target=>target.deviceId===ids[0])||{}).name:'';
    let message=firmwareKind()==='Gateway'
      ?(one?one+' restarts to install it. Its cameras, and the REMI cameras that reach RCPs through it, drop until it is back, so only go ahead if none of them is on air.':'Each one restarts to install it. Their cameras, and the REMI cameras that reach RCPs through them, drop until each is back, so only update Gateways whose cameras aren’t on air.')
      :one?one+' restarts to install it, so only go ahead if it isn’t on air.':'Each one restarts to install it, so only update '+firmwareKind()+'s that aren’t on air.';
    // An RCP's panel settings are saved before the file goes and put back once it is up again (0.6.8). One whose settings
    // haven't been read is named, since its settings may start afresh with nothing to put back.
    const unread=firmwareKind()==='RCP'?firmware.targets.filter(target=>ids.includes(target.deviceId)&&target.panel&&!/^Keeps/.test(target.panel)).map(target=>target.name):[];
    const panelLine=firmwareKind()!=='RCP'?'':' Hubble saves '+(one?'its':'each one’s')+' panel settings first and puts them back once it is up again.'+(unread.length?' '+unread.join(', ')+(unread.length===1?' hasn’t':' haven’t')+' reported its panel settings, so they can’t be put back.':'');
    message+=panelLine;
    if(!await askFirst({title:'Install this firmware on '+(one||firmwareCount(ids.length))+'?',message,confirmLabel:'Install'}))return;
    try{
      const started=await firmwareApi.install({packageId:firmware.pkg.id,deviceIds:ids});
      firmware.job={id:started.jobId,state:'running',targets:[]};
      firmware.summary='Installing on '+firmwareCount(ids.length);
      clearInterval(firmware.timer);firmware.timer=setInterval(firmwarePoll,1000);
      await firmwarePoll();
    }catch(error){firmware.error=String(error&&error.message||error);}
    renderFirmware();
  }
  // Installing or finished: the file was used, so nothing else can be chosen until a new file is sent.
  // While the file is still being sent, the rows can be ticked; only Install waits for it.
  const firmwareLocked=()=>Boolean(firmware.job)||firmware.sending;
  function firmwareRow(target){
    const job=firmware.job, progress=job?job.targets.find(item=>item.deviceId===target.deviceId):null;
    const checked=firmware.selected.has(target.deviceId);
    const disabled=!target.selectable||Boolean(firmware.job);
    // Once a device is back, its row shows what its own page says it runs now, not what it ran when the file was chosen.
    const info=progress&&progress.current||target.current;
    const current=info?(esc(info.osVersion||'Unknown')+' · '+esc(info.rootfs||'')):target.checking?'<span class="hc-muted">Reading…</span>':'Not read';
    let status=target.checking?'<span class="hc-muted">Checking…</span>':target.selectable?(target.reason?'<span class="hc-pending-text">'+esc(target.reason)+'</span>':'Ready'):esc(target.reason||'Not available');
    let result='<span class="hc-muted">'+(target.selectable?'Not started':'Not sent')+'</span>';
    // What becomes of an RCP's panel settings: kept, or why not, and once it is back how many were put back.
    const panelText=progress&&progress.panel||(target.selectable?target.panel:'');
    const panelWarn=/couldn’t|weren’t|haven’t|not confirmed|not on this firmware/.test(panelText||'');
    const panelNote=panelText?'<div class="'+(panelWarn?'hc-pending-text':'hc-muted')+' cv-fw-panel" data-role="fw-panel">'+esc(panelText)+'</div>':'';
    if(progress){
      status=esc(progress.step||'');
      const percent=progress.percent==null?0:Math.max(0,Math.min(100,progress.percent));
      result=progress.phase==='failed'?'<span class="hc-error-text">'+esc(progress.error||progress.result||'Failed')+'</span>'
        :progress.phase==='done'?'<span class="hc-status hc-online"><span class="hc-dot"></span>'+esc(progress.result||'Installed')+'</span>'
        :'<div class="hc-progress" role="progressbar" aria-label="Install progress for '+esc(target.name)+'" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+percent+'"><span style="width:'+percent+'%"></span></div>';
    }
    return '<tr data-device="'+esc(target.deviceId)+'"><td><input type="checkbox" data-fw-select="'+esc(target.deviceId)+'" aria-label="Install on '+esc(target.name)+'"'+(checked?' checked':'')+(disabled?' disabled':'')+'></td>'
      +'<td>'+esc(target.name)+'</td><td>'+esc(target.kind)+'</td><td class="hc-mono">'+esc(target.address)+'</td><td>'+current+'</td><td>'+status+'</td><td>'+result+panelNote+'</td></tr>';
  }
  function renderFirmware(){
    const panel=root.querySelector('#hc-firmware');
    if(!panel)return;
    const pkg=firmware.pkg, job=firmware.job, n=firmware.selected.size, running=Boolean(job&&job.state!=='done');
    const warnings=pkg?pkg.warnings.map(text=>'<div class="hc-pending-text">'+esc(text)+'</div>').join(''):'';
    const problems=pkg?pkg.problems.map(text=>'<div class="hc-error-text">'+esc(text)+'</div>').join(''):'';
    const error=firmware.error?'<div class="hc-error" role="alert">'+esc(firmware.error)+'</div>':'';
    // The button keeps its label and width while it works; the count of devices is in the rows' ticks.
    panel.querySelector('[data-role="fw-summary"]').textContent=firmware.summary||(pkg?'':'Choose a file to start');
    panel.querySelector('[data-role="fw-file-name"]').textContent=pkg?pkg.fileName+' · '+(pkg.version||'version unknown')+(pkg.family?' · '+pkg.family:''):(firmware.file?firmware.file.name:'No file chosen');
    panel.querySelector('[data-role="fw-messages"]').innerHTML=error+problems+warnings;
    const install=panel.querySelector('[data-action="fw-install"]');
    install.textContent='Install';install.setAttribute('aria-busy',String(running));install.setAttribute('aria-label','Install on '+firmwareCount(n));
    install.disabled=!n||firmwareLocked()||!pkg||!pkg.ready||pkg.problems.length>0;
    // Off, it says what it is waiting for.
    const why=!install.disabled||firmwareLocked()?'':!pkg?'Choose a firmware file first':pkg.problems.length>0?'This file can’t be installed':!pkg.ready?'The file is still being read':'Tick a device to install on';
    if(why){if(install.title!==why)install.title=why;}else if(install.hasAttribute('title'))install.removeAttribute('title');
    panel.querySelector('[data-action="fw-choose"]').disabled=running||firmware.sending;
    const body=panel.querySelector('[data-role="fw-rows"]');
    body.innerHTML=firmware.targets.length?firmware.targets.map(firmwareRow).join(''):'<tr class="cv-empty-row"><td colspan="7"><div class="cv-empty-card"><h2>No firmware file yet</h2><p>Choose a RIO, RCP or Gateway firmware file (.swu). Hubble checks it against each device and lists the ones it can go to before anything is sent.</p></div></td></tr>';
    const foot=panel.querySelector('[data-role="fw-foot"]');
    const selectable=firmware.targets.filter(target=>target.selectable).length;
    foot.textContent=pkg?(n+' selected · '+selectable+' can take this file · '+firmware.targets.length+' managed devices'):'Files are checked against each device before anything is sent';
  }
  function initializeFirmwareTab(){
    const nav=root.querySelector('.hc-tabs'), main=root.querySelector('.hc-main');
    if(!nav||!main||!moduleBridge||typeof moduleBridge.firmwareBegin!=='function')return;
    const tab=document.createElement('button');
    tab.className='hc-tab';tab.setAttribute('role','tab');tab.id='hc-tab-firmware';tab.setAttribute('aria-controls','hc-firmware');tab.setAttribute('aria-selected','false');tab.dataset.tab='firmware';tab.textContent='Firmware';
    nav.appendChild(tab);
    const panel=document.createElement('section');
    panel.id='hc-firmware';panel.className='hc-panel';panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby','hc-tab-firmware');panel.hidden=true;
    panel.innerHTML='<div class="hc-toolbar"><div class="hc-toolbar-title"><h3>Firmware update</h3><span data-role="fw-summary">Choose a file to start</span></div>'
      +'<button class="hc-button" data-action="fw-choose">Choose file</button><input type="file" accept=".swu" hidden data-role="fw-input" aria-label="Firmware file">'
      +'<button class="hc-primary" data-action="fw-install" disabled>Install</button></div>'
      +'<div class="hc-scan-status"><div><span data-role="fw-file-name">No file chosen</span></div></div>'
      +'<div data-role="fw-messages"></div>'
      +'<div class="hc-scroll"><table class="hc-results-table" aria-label="Devices for firmware update"><thead><tr><th></th><th>Device</th><th>Type</th><th>Address</th><th>Running now</th><th>Status</th><th>Result</th></tr></thead><tbody data-role="fw-rows"></tbody></table></div>'
      +'<div class="hc-panel-foot"><span data-role="fw-foot">Files are checked against each device before anything is sent</span><span class="hc-caption">Devices that can’t take this file are greyed out</span></div>';
    main.insertBefore(panel,main.querySelector('.hc-global-foot'));
    const input=panel.querySelector('[data-role="fw-input"]');
    // Only real changes are written: a write that repeats a value would send this observer round again forever.
    const setSelected=(el,value)=>{if(el.getAttribute('aria-selected')!==value)el.setAttribute('aria-selected',value);};
    const show=on=>{
      if(!on&&panel.hidden)return;
      panel.hidden=!on;setSelected(tab,String(on));
      if(on){
        nav.querySelectorAll('[data-tab]').forEach(el=>{if(el!==tab)setSelected(el,'false');});
        root.querySelectorAll('.hc-panel').forEach(el=>{if(el!==panel&&!el.hidden)el.hidden=true;});
      }
    };
    tab.addEventListener('click',()=>show(true));
    nav.addEventListener('click',event=>{const other=event.target.closest('[data-tab]');if(other&&other!==tab)show(false);});
    new MutationObserver(()=>{if(!panel.hidden&&nav.querySelector('[data-tab]:not([data-tab="firmware"])[aria-selected="true"]'))show(false);}).observe(nav,{attributes:true,subtree:true,attributeFilter:['aria-selected']});
    panel.addEventListener('click',event=>{
      if(event.target.closest('[data-action="fw-choose"]'))input.click();
      if(event.target.closest('[data-action="fw-install"]'))void firmwareInstall();
    });
    input.addEventListener('change',()=>{const file=input.files&&input.files[0];input.value='';void firmwareChoose(file);});
    panel.addEventListener('change',event=>{const box=event.target.closest('[data-fw-select]');if(box)firmwareSelect(box.dataset.fwSelect,box.checked);});
    renderFirmware();
  }
