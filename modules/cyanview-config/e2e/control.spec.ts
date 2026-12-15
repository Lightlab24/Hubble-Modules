import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { pickChoice } from './guide-controls.js';
import { editCell } from './sheet-cells.js';

// A managed fleet where only Stage RIO has a camera, and nothing has been ticked or refreshed.
async function openFleet(page: Page, request: APIRequestContext) {
  await request.post('/__reset',{data:{sample:false,remi:true}});
  const ui=page.frameLocator('iframe'),rio=ui.locator('[data-controller="CY-RIO-1-10"]'),row=rio.locator('tr[data-id]').first();
  const show=async()=>{
    await expect(ui.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
    await ui.locator('[data-tab="setup"]').click().then(() => pickChoice(ui.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
    if(!await row.isVisible())await rio.locator('[data-action="toggle-controller"]').click();
    await expect(row).toBeVisible();
  };
  await page.goto('/');await show();
  return {ui,rio,row,show,rcp:ui.locator('[data-controller="CY-RCP-1-20"]'),control:row.locator('[data-column="control"]'),status:row.locator('[data-column="cameraStatus"]'),
    live:ui.locator('[data-role="live-summary"]'),note:rio.locator('[data-connection-note]')};
}
const mark=(group:Locator)=>group.locator('.hc-controller-header > .hc-status');
const inspect=async(request:APIRequestContext)=>(await request.get('/__inspect')).json();
const stored=async(request:APIRequestContext,id:string)=>(await inspect(request)).records.find(([key]:[string])=>key===id)?.[1].value;

// Camera Control Enabled, its count, Single switch and Enable all are off the page (asked Dec 15, 2026). The setting
// stays, and the worker keeps taking it through camera-control-mutate, as the Button Matrix's actions do.
const mutate=(request:APIRequestContext,mutations:object[])=>request.post('/__rpc',{data:{commandId:'camera-control-mutate',value:{mutations}}}).then(response=>response.json());

test('Camera Control Enabled, its count, Single switch and Enable all are not on the page', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await request.post('/__reset', { data: { sample: true } });
  await page.goto('/');
  const ui=page.frameLocator('iframe');
  await expect(ui.locator('[data-role="saved-label"]')).toContainText('Sample data');
  await ui.locator('[data-tab="setup"]').click().then(() => pickChoice(ui.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  const group=ui.locator('[data-role="controllers"] > [data-controller="rcp1"]');
  await expect(group.locator('tr[data-id]')).toHaveCount(4);
  await expect(group.locator('[data-column="controlEnabled"]')).toHaveCount(0);
  await expect(group.locator('[data-control-count]')).toHaveCount(0);
  await expect(group.locator('input[data-control-single]')).toHaveCount(0);
  await expect(group.locator('button[data-action="control-enable-all"]')).toHaveCount(0);
  await expect(ui.getByText('Single switch',{exact:true})).toHaveCount(0);
  // Nor is it one of the columns to choose.
  await group.getByRole('button',{name:'Choose visible columns',exact:true}).click();
  await ui.getByRole('searchbox',{name:'Search columns'}).fill('Control');
  await expect(ui.getByRole('menuitemcheckbox',{name:/Camera Control Enabled/})).toHaveCount(0);
  await page.keyboard.press('Escape');
  // The Cameras sheet, under either view, has no such column.
  await expect(ui.locator('[data-controller="__camera-setup__"] [data-column="controlEnabled"]')).toHaveCount(0);
  await pickChoice(ui.locator('.hc-panel:not([hidden])'), 'View', 'Device list');
  await expect(ui.locator('[data-controller="__camera-setup__"] tbody tr[data-id]').first()).toBeVisible();
  await expect(ui.locator('[data-column="controlEnabled"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the worker still keeps Camera Control Enabled, Enable all and Single switch, and a failed save changes nothing', async ({page,request})=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await request.post('/__reset',{data:{sample:false,remi:true}});await page.goto('/');
  const ui=page.frameLocator('iframe');await expect(ui.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await ui.locator('[data-tab="setup"]').click().then(() => pickChoice(ui.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  const rio=ui.locator('[data-role="controllers"] > [data-controller="CY-RIO-1-10"]');
  if(!await rio.locator('tr[data-id]').first().isVisible())await rio.locator('[data-action="toggle-controller"]').click();
  const cameraId=await rio.locator('tr[data-id]').first().getAttribute('data-id');
  const saved=async()=>(await stored(request,'camera-control'));
  expect((await mutate(request,[{kind:'all',controllerId:'CY-RIO-1-10',enabled:true}])).error).toBeUndefined();
  await expect.poll(async()=>(await saved())?.enabled?.[cameraId!]).toBe(true);
  await mutate(request,[{kind:'single',controllerId:'CY-RIO-1-10',enabled:true}]);
  await expect.poll(async()=>(await saved())?.singleSwitch?.['CY-RIO-1-10']).toBe(true);
  // A save that fails leaves what was saved.
  await request.post('/__simulate',{data:{failControlWrite:true}});
  expect((await mutate(request,[{kind:'camera',controllerId:'CY-RIO-1-10',cameraId,enabled:false}])).error).toContain('Simulated storage failure');
  expect((await saved())?.enabled?.[cameraId!]).toBe(true);
  await mutate(request,[{kind:'camera',controllerId:'CY-RIO-1-10',cameraId,enabled:false}]);
  await expect.poll(async()=>(await saved())?.enabled?.[cameraId!]??false).toBe(false);
  // The page draws none of it, and still opens on its view.
  await page.reload();
  await expect(rio).toBeVisible();
  await expect(ui.locator('[data-control-count], input[data-control-single], [data-column="controlEnabled"]')).toHaveCount(0);
  expect((await inspect(request)).actions).toHaveLength(0);
  expect(errors).toEqual([]);
});

test('Recording and Status follow the camera live and stay read-only', async ({page,request})=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await request.post('/__reset',{data:{sample:false,remi:true}});await page.goto('/');
  const ui=page.frameLocator('iframe');await expect(ui.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await ui.locator('[data-tab="setup"]').click().then(() => pickChoice(ui.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  const group=ui.locator('[data-controller="CY-RIO-1-10"]');
  if(!await group.locator('tr[data-id]').first().isVisible())await group.locator('[data-action="toggle-controller"]').click();
  const row=group.locator('tr[data-id]').first();
  const recording=row.locator('[data-column="recording"]'),status=row.locator('[data-column="cameraStatus"]');
  const mqtt=(topic:string,value:string)=>request.post('/__simulate',{data:{mqtt:{topic,value}}});
  // Every managed RCP and RIO is watched from the start, ticked or not.
  await expect(recording).toHaveText('Stopped');await expect(status).toHaveText('Ready');
  // Camera Control Enabled is off the page; the worker takes it as the Button Matrix gives it.
  await mutate(request,[{kind:'camera',controllerId:'CY-RIO-1-10',cameraId:await row.getAttribute('data-id'),enabled:true}]);
  await expect.poll(async()=>Object.values((await stored(request,'camera-control'))?.enabled??{})).toEqual([true]);
  await expect(recording).toHaveText('Stopped');await expect(status).toHaveText('Ready');
  await mqtt('unit/a/camhead/status/volatile/recording','1');
  await expect(recording).toHaveText('Recording');await expect(recording.locator('[data-hubble-status][data-tone="failure"]')).toBeVisible();
  await mqtt('unit/a/camhead/status/volatile/rec_lock','1');
  await expect(status).toHaveText('Recording locked');
  await mqtt('unit/a/camhead/status/volatile/control','offline');
  await expect(recording).toHaveText('Unknown');await expect(status).toHaveText('Camera offline');
  await page.screenshot({path:'artifacts/cyanview-0.1.30-recording-status.png'});
  // A camera that comes back has to report again before it can be trusted.
  await mqtt('unit/a/camhead/status/volatile/control','online');
  await expect(status).toHaveText('Waiting for camera status');
  await mqtt('unit/a/camhead/status/volatile/recording','1');
  await expect(recording).toHaveText('Recording');await expect(status).toHaveText('Recording locked');
  // Read-only: selecting shows the value, and a paste changes nothing.
  await recording.click();
  await expect(group.locator('[data-camera-location]')).toHaveText(/Recording$/);
  const table=group.getByRole('grid');
  await table.evaluate(element=>{const data=new DataTransfer();data.setData('text/plain','Stopped');element.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));});
  await expect(recording).toHaveText('Recording');
  // Sorting by either column keeps the row painting.
  await group.locator('[data-sort-field="recording"]').click();
  await expect(group.locator('[data-sort-field="recording"]')).toBeVisible();
  await expect(group.locator('tr[data-id]').first().locator('[data-column="recording"]')).toHaveText('Recording');
  const inspected=await(await request.get('/__inspect')).json();
  expect(inspected.actions).toHaveLength(0);
  expect(errors).toEqual([]);
});

test('Recording and Status can be hidden, and stay hidden after a reload', async ({page,request})=>{
  await request.post('/__reset',{data:{sample:true}});await page.goto('/');
  const ui=page.frameLocator('iframe');await expect(ui.locator('[data-role="saved-label"]')).toContainText('Sample data');
  await ui.locator('[data-tab="setup"]').click().then(() => pickChoice(ui.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  const group=ui.locator('[data-controller="rcp1"]');
  await expect(group.locator('td[data-column="recording"]')).toHaveCount(4);await expect(group.locator('td[data-column="cameraStatus"]')).toHaveCount(4);
  await group.getByRole('button',{name:'Choose visible columns',exact:true}).click();
  await ui.getByRole('searchbox',{name:'Search columns'}).fill('Recording');
  await ui.getByRole('menuitemcheckbox',{name:'Recording status',exact:true}).click();
  await page.keyboard.press('Escape');
  await expect(group.locator('td[data-column="cameraStatus"]')).toHaveCount(0);await expect(group.locator('td[data-column="recording"]')).toHaveCount(4);
  const hidden=async()=>(await(await request.post('/__rpc',{data:{commandId:'read-plan'}})).json()).result.plan?.uiState?.privateContent?.hiddenCameraColumnsByDevice?.rcp1;
  await expect.poll(hidden).toContain('cameraStatus');
  await page.reload();await ui.locator('[data-tab="setup"]').click().then(() => pickChoice(ui.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  await expect(group.locator('td[data-column="recording"]')).toHaveCount(4);await expect(group.locator('td[data-column="cameraStatus"]')).toHaveCount(0);
});

test('an open page follows a restarted worker instead of ignoring its lower sequence', async ({page,request})=>{
  const {row,control,rio}=await openFleet(page,request);
  await expect(control).toHaveText('Online');
  // Several real changes, so the page has counted well past where a new worker starts. Camera Control Enabled is off
  // the page, so they go to the worker as the Button Matrix sends them.
  const cameraId=await row.getAttribute('data-id');
  for(const enabled of [true,false,true])await mutate(request,[{kind:'camera',controllerId:'CY-RIO-1-10',cameraId,enabled}]);
  await expect.poll(async()=>(await stored(request,'camera-control'))?.enabled?.[cameraId!]).toBe(true);
  // The new worker's broker doesn't answer yet, so what it reports differs from what the page shows.
  await request.post('/__simulate',{data:{mqttControls:{silent:true}}});
  await request.post('/__restart');
  await expect(control).toHaveText('Not checked');await expect(mark(rio)).toHaveText('Not checked');
});

test('after a worker restart every RCP and RIO answers by itself, and nothing reads Offline before it has been tried', async ({page,request})=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  const {ui,rio,rcp,show,control,status,live,note}=await openFleet(page,request);
  // Nothing is ticked and nothing has been refreshed.
  expect(Object.values((await stored(request,'camera-control'))?.enabled??{}).some(Boolean)).toBe(false);
  await expect(mark(rio)).toHaveText('Online');await expect(mark(rcp)).toHaveText('Online');
  await expect(control).toHaveText('Online');await expect(status).toHaveText('Ready');
  await expect(note).toHaveText('Connected at 10.192.1.10');
  await expect(live).toContainText('3 of 3 devices online');await expect(live).not.toContainText('not checked');
  expect((await inspect(request)).opened).toEqual([0,0,0]);
  await page.screenshot({path:'artifacts/cyanview-0.1.30-control-status.png'});
  // Have the page save what it shows, so old status is there to come back.
  await ui.getByRole('button',{name:'Refresh all',exact:true}).click();
  await expect(ui.locator('[data-hubble-toast-title]').filter({ hasText: 'Settings refreshed' }).last()).toHaveText('Settings refreshed');
  await expect.poll(async()=>(await stored(request,'plan'))?.devices?.map((device:{online:unknown})=>device.online)).toEqual([true,true,true]);
  // A real host reloads the page when it restarts a worker. These brokers accept the connection and don't answer yet.
  await request.post('/__simulate',{data:{mqttControls:{silent:true}}});
  const before=await inspect(request);
  await request.post('/__restart');await page.reload();await show();
  await expect(status).toHaveText('Connecting to the controller');
  await expect(mark(rio)).toHaveText('Not checked');await expect(mark(rcp)).toHaveText('Not checked');
  await expect(control).toHaveText('Not checked');await expect(note).toHaveText('Not checked yet');
  await expect(live).toContainText('0 of 3 devices online · 3 not checked');
  await expect(ui.getByText('Offline',{exact:true})).toHaveCount(0);
  expect(await control.evaluate(cell=>cell.scrollWidth<=cell.clientWidth),'The label fits at the default width').toBe(true);
  await page.screenshot({path:'artifacts/cyanview-0.1.30-not-checked.png'});
  expect((await inspect(request)).opened).toEqual(before.opened);
  await request.post('/__simulate',{data:{mqttControls:{silent:false}}});
  await expect(control).toHaveText('Online',{timeout:10000});await expect(status).toHaveText('Ready');await expect(mark(rcp)).toHaveText('Online');
  expect(errors).toEqual([]);
});

test('a camera deleted and added back on the controller appears with no Refresh all, keeps its tick and leaves pending edits alone', async ({page,request})=>{
  const {ui,rio,row:first,rcp}=await openFleet(page,request);
  const simulate=(data:object)=>request.post('/__simulate',{data});
  // Camera Control Enabled is off the page; the worker takes it as the Button Matrix gives it.
  const enabled=async()=>Object.values((await stored(request,'camera-control'))?.enabled??{});
  await mutate(request,[{kind:'camera',controllerId:'CY-RIO-1-10',cameraId:await first.getAttribute('data-id'),enabled:true}]);
  await expect.poll(enabled).toEqual([true]);
  await expect(ui.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect(rio.locator('[data-column="control"]').first()).toHaveText('Online');
  await page.waitForTimeout(700);
  const before=(await inspect(request)).opened;
  await simulate({rekeyCamera:'readded'});
  await simulate({mqtt:{topic:'unit/readded/camhead/status/persist/number',value:'9'}});
  const row=rio.locator('tr[data-id$=":camera:readded"]');
  await expect(row).toHaveCount(1);
  await expect(rio.locator('tr[data-id]')).toHaveCount(1);
  await expect.poll(async()=>(await stored(request,'camera-control'))?.enabled?.[(await row.getAttribute('data-id'))!]).toBe(true);
  // Same number on the same controller, so it is still the camera Hubble had, not one to list apart.
  await expect(ui.locator('[data-role="outside"] tbody tr')).toHaveCount(0);
  expect((await inspect(request)).opened[0]).toBe(before[0]+1);
  // Noticing a change isn't Refresh all, so nothing waiting to send is thrown away.
  const name=row.locator('[data-field="name"]');
  await editCell(name, 'Staged', 'Enter');
  await simulate({mqtt:{topic:'unit/more/camhead/status/persist/number',value:'11'}});
  await expect.poll(async()=>(await inspect(request)).opened[0]).toBe(before[0]+2);
  await expect(rio.locator('tr[data-id] [data-field="name"]').first()).toHaveText('Staged');
  await expect(rcp).toBeVisible();
});

test('Refresh all picks up outside changes in a one-off read, and leaves RCP and RIO status to MQTT', async ({page,request})=>{
  const {ui,rio,row,control,status}=await openFleet(page,request);
  const toast=ui.locator('[data-hubble-toast-title]'),refresh=ui.getByRole('button',{name:'Refresh all',exact:true});
  const simulate=(data:object)=>request.post('/__simulate',{data});
  await expect(control).toHaveText('Online');
  await simulate({cameraName:'Changed outside'});
  await refresh.click();await expect(refresh).toBeEnabled();
  await expect(toast.filter({ hasText: 'Settings refreshed' }).last()).toHaveText('Settings refreshed');
  await expect(row.locator('[data-field="name"]')).toHaveText('Changed outside');
  await expect.poll(async()=>(await inspect(request)).openSockets,'Nothing stays open').toEqual([0,0,0]);
  // With the broker gone, a successful read can't make the controller look ready for commands.
  await simulate({closeBroker:true});
  await expect(mark(rio)).toHaveText('Offline');await expect(control).toHaveText('Offline');
  await refresh.click();await expect(refresh).toBeEnabled();
  await expect(mark(rio)).toHaveText('Offline');await expect(control).toHaveText('Offline');await expect(status).toHaveText('CyanView RCP is unavailable');
});

test('Refresh all names a controller it could not read, without changing its MQTT status', async ({page,request})=>{
  const {ui,rio,control}=await openFleet(page,request);
  await expect(control).toHaveText('Online');
  await request.post('/__simulate',{data:{closeController:true}});
  await ui.getByRole('button',{name:'Refresh all',exact:true}).click();
  await expect(ui.locator('[data-hubble-toast-title]').filter({ hasText: 'Could not read Stage RIO' }).last()).toHaveText('Could not read Stage RIO');
  await expect(mark(rio)).toHaveText('Online');await expect(control).toHaveText('Online');
});

test('Offline only follows a connection that failed or a camera that reported it', async ({page,request})=>{
  const {rio,rcp,control,status,live,note}=await openFleet(page,request);
  const simulate=(data:object)=>request.post('/__simulate',{data});
  await expect(control).toHaveText('Online');
  // An open page drops what the old worker reported. The new worker's attempt is still out, so there's no answer yet.
  await simulate({mqttControls:{silent:true}});
  await request.post('/__restart');
  await expect(status).toHaveText('Connecting to the controller');
  await expect(control).toHaveText('Not checked');await expect(mark(rio)).toHaveText('Not checked');await expect(mark(rcp)).toHaveText('Not checked');
  await expect(mark(rio)).toHaveText('Offline',{timeout:6000});await expect(control).toHaveText('Offline');
  await expect(status).toHaveText('CyanView RCP connection timed out');await expect(note).toHaveText('Last reported offline');
  await expect(live).toContainText('0 of 3 devices online');
  // It reconnects by itself.
  await simulate({mqttControls:{silent:false}});
  await expect(control).toHaveText('Online',{timeout:8000});await expect(status).toHaveText('Ready');await expect(mark(rio)).toHaveText('Online');
  // A camera that reports offline doesn't take its controller with it.
  await simulate({mqtt:{topic:'unit/a/camhead/status/volatile/control',value:'offline'}});
  await expect(control).toHaveText('Offline');await expect(status).toHaveText('Camera offline');await expect(mark(rio)).toHaveText('Online');
  await simulate({mqtt:{topic:'unit/a/camhead/status/volatile/control',value:'online'}});
  await expect(control).toHaveText('Online');
  await simulate({closeBroker:true});
  await expect(mark(rio)).toHaveText('Offline');await expect(control).toHaveText('Offline');
  expect((await inspect(request)).actions).toHaveLength(0);
});

test('a Gateway is watched over MQTT like an RCP, and its cameras can be ticked', async ({page,request})=>{
  await request.post('/__reset',{data:{sample:false,gateway:true}});await page.goto('/');
  const ui=page.frameLocator('iframe'),refresh=ui.getByRole('button',{name:'Refresh all',exact:true});
  const group=ui.locator('[data-controller="CY-GWY-1-10"]'),row=group.locator('tr[data-id]').first(),control=row.locator('[data-column="control"]'),note=group.locator('[data-connection-note]');
  const show=async()=>{
    await expect(ui.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
    await ui.locator('[data-tab="setup"]').click().then(() => pickChoice(ui.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
    if(!await row.isVisible())await group.locator('[data-action="toggle-controller"]').click();
  };
  await expect(ui.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  // The Devices sheet adds a device by its IP in its last row.
  await ui.locator('[data-device-add]').fill('10.192.1.10');
  await ui.locator('[data-device-add]').press('Enter');
  await expect(ui.locator('[data-role="devices-part-name"]')).toHaveAttribute('data-hubble-count', '1');
  // What is already on a controller added by hand is listed under Not set up by Hubble until it is moved in.
  await ui.locator('[data-tab="setup"]').click();
  await ui.locator('[data-role="outside"]').getByRole('button', { name: 'Move all to my cameras' }).click();
  await show();
  // Its broker answers, as an RCP's does.
  await expect(mark(group)).toHaveText('Online');await expect(control).toHaveText('Online');await expect(note).toHaveText('Connected at 10.192.1.10');
  await expect.poll(async()=>(await inspect(request)).mqttConnections).toBeGreaterThan(0);
  await expect.poll(async()=>(await inspect(request)).openSockets,'Nothing stays open').toEqual([0]);
  // Camera Control Enabled is off the page; the worker takes it as the Button Matrix gives it.
  await mutate(request,[{kind:'camera',controllerId:'CY-GWY-1-10',cameraId:await row.getAttribute('data-id'),enabled:true}]);
  await expect.poll(async()=>Object.values((await stored(request,'camera-control'))?.enabled??{})).toEqual([true]);
  // A new worker answers by itself, with no Refresh all, and the tick stays.
  await request.post('/__restart');await page.reload();await show();
  await expect(mark(group)).toHaveText('Online');await expect(control).toHaveText('Online');
  expect(Object.values((await stored(request,'camera-control'))?.enabled??{})).toEqual([true]);
  // With the broker gone it reads Offline, and a read that succeeds can't make it look ready.
  await request.post('/__simulate',{data:{closeBroker:true}});
  await expect(mark(group)).toHaveText('Offline');await expect(control).toHaveText('Offline');
  await refresh.click();await expect(refresh).toBeEnabled();
  await expect(mark(group)).toHaveText('Offline');await expect(note).toHaveText('Last reported offline');
  expect((await inspect(request)).actions).toHaveLength(0);
});

test('sample data keeps its own status', async ({page,request})=>{
  await request.post('/__reset',{data:{sample:true}});await page.goto('/');
  const ui=page.frameLocator('iframe');
  await expect(ui.locator('[data-role="saved-label"]')).toContainText('Sample data');
  await ui.locator('[data-tab="setup"]').click().then(() => pickChoice(ui.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  await expect(mark(ui.locator('[data-controller="rcp1"]'))).toHaveText('Online');
  await expect(mark(ui.locator('[data-controller="rio3"]'))).toHaveText('Offline');
  await expect(ui.locator('[data-role="live-summary"]')).toContainText('4 of 5 devices online');
  await expect(ui.locator('[data-role="live-summary"]')).not.toContainText('not checked');
});

test('a one-off read during a REMI send says nothing about live status', async ({page,request})=>{
  const {ui,rcp}=await openFleet(page,request);
  await rcp.locator('[data-action="toggle-controller"]').click();
  await rcp.locator('[data-action="open-remi-panel"]').click();
  const panel=rcp.locator('[data-remi-panel]');
  await expect(panel.locator('[data-remi-source]')).toHaveValue('CY-RIO-1-10');
  await panel.getByRole('button',{name:'Add',exact:true}).click();
  await expect(panel.getByText('Not sent · add',{exact:true})).toBeVisible();
  await request.post('/__simulate',{data:{closeBroker:true}});
  await expect(mark(rcp)).toHaveText('Offline');
  // With state held back, nothing can correct a wrong mark.
  await request.post('/__simulate',{data:{pauseState:true}});
  await rcp.locator('[data-action="send-controller"]').click();
  await ui.getByRole('dialog', { name: 'Send camera changes' }).locator('[data-hubble-dialog-actions] button').last().click();
  await expect(rcp.locator('[data-remi-model]')).toHaveText('Venice-IP');
  await expect(mark(rcp)).toHaveText('Offline');
});
