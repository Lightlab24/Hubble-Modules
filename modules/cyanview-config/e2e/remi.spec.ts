import { expect, test, type FrameLocator } from '@playwright/test';
import { choose, chosen, pickChoice, segmentChoice } from './guide-controls.js';
import { editCell, typeInCell } from './sheet-cells.js';

// Pending sends doesn't open by itself; this opens it if it's shut.
async function openPending(frame: FrameLocator) {
  const list = frame.locator('[data-hubble-side-panel]:has([data-role="pending-sends"])');
  if (await list.isHidden()) await frame.locator('.hc-panel:not([hidden]) [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]').click();
  await expect(list).toBeVisible();
  return list;
}
test('adding and renaming a RIO camera updates a chain in Configuration', async ({ page, request }) => {
  await request.post('/__reset', { data: { sample:false, remi:true } });
  await page.goto('/');
  const ui = page.frameLocator('iframe');
  await expect(ui.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await ui.locator('[data-tab="setup"]').click().then(() => pickChoice(ui.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  const sheet = (id:string) => ui.locator('[data-controller="'+id+'"]');
  const expectImported = async (id:string, source:string) => {
    await expect(sheet(id).locator('[data-remi-model]')).toHaveText('Venice-IP');
    await expect(sheet(id).locator('[data-remi-model-source]')).toHaveText(source);
    await expect(sheet(id).locator('[data-column="model"]')).not.toContainText(/cyan\s*-\s*imported/i);
  };
  const open = async (id:string) => {
    const group = sheet(id);
    if (!await group.locator('[data-control="camera-count"]').locator('xpath=..').isVisible()) await group.locator('[data-action="toggle-controller"]').click();
    await group.locator('[data-action="open-remi-panel"]').click();
    return group.locator('[data-remi-panel]');
  };
  const master = await open('CY-RCP-1-20');
  await expect(master.locator('[data-remi-source]')).toHaveValue('CY-RIO-1-10');
  await expect(master.getByRole('button',{name:'Source IP'})).toBeHidden();
  await master.getByRole('button',{name:'Add',exact:true}).click();
  await expect(master.getByText('Not sent · add',{exact:true})).toBeVisible();
  await sheet('CY-RCP-1-20').locator('[data-action="send-controller"]').click();
  await expect(ui.getByRole('dialog')).toContainText('Import 1 · Wide · Stage RIO');
  await ui.getByRole('dialog', { name: 'Send camera changes' }).locator('[data-hubble-dialog-actions] button').last().click();
  await expectImported('CY-RCP-1-20','Stage RIO');
  // Camera Control Enabled is off the page; the worker takes it for the imported camera as the Button Matrix gives it.
  const imported=sheet('CY-RCP-1-20').locator('tr[data-id]').first();
  const beforeControl=(await(await request.get('/__inspect')).json()).fleet[1].actions.length;
  await request.post('/__rpc',{data:{commandId:'camera-control-mutate',value:{mutations:[{kind:'camera',controllerId:'CY-RCP-1-20',cameraId:await imported.getAttribute('data-id'),enabled:true}]}}});
  await expect.poll(async()=>{
    const state=await(await request.get('/__state')).json();
    return Object.values(state.values.cameraControl.enabled).filter(Boolean).length;
  }).toBe(1);
  expect((await(await request.get('/__inspect')).json()).fleet[1].actions).toHaveLength(beforeControl);

  await ui.locator('[data-tab="setup"]').click().then(() => pickChoice(ui.locator('.hc-panel:not([hidden])'), 'View', 'Device list'));
  const deviceName = ui.locator('[data-role="device-sheet"] td[data-hubble-row="CY-RIO-1-10"][data-hubble-column="name"]');
  await typeInCell(deviceName, 'Stage Left');
  await expect(deviceName.locator('.hc-device-name')).toHaveText('Stage Left');
  await ui.locator('[data-tab="setup"]').click().then(() => pickChoice(ui.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  await expect(chosen(master.getByRole('combobox', { name: 'REMI source', exact: true }))).toHaveText('Stage Left · RIO');
  await expectImported('CY-RCP-1-20','Stage Left');

  await pickChoice(ui, 'Send mode', 'Auto send');
  const leaf = await open('CY-RCP-1-30');
  await choose(leaf, 'REMI source', 'Master RCP · RCP');
  await leaf.getByRole('button',{name:'Add',exact:true}).click();
  await expectImported('CY-RCP-1-30','Stage Left');

  const sourceName = sheet('CY-RIO-1-10').locator('[data-field="name"]');
  await editCell(sourceName, 'Stage wide', 'Enter');
  for (const id of ['CY-RCP-1-20','CY-RCP-1-30']) {
    const name = sheet(id).locator('[data-field="name"]');
    await expect(name).toHaveText('Stage wide');
    // A REMI copy takes its name from the camera it copies: its cell can't be changed.
    await expect(name).toHaveAttribute('data-cv-off', '');
    await expectImported(id,'Stage Left');
  }
  const { fleet } = await (await request.get('/__inspect')).json();
  for (const device of fleet.slice(1)) {
    expect(device.actions.filter((action:any)=>action.new?.[0]==='CyElement.SessionImporter')).toHaveLength(1);
    expect(device.actions.filter((action:any)=>action.update?.changes?.auto_camera==='0')).toHaveLength(1);
    expect(Object.values(device.config.Camera)).toHaveLength(1);
  }
  await expect(ui.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await page.reload();
  await expect(segmentChoice(ui.locator('.hc-panel:not([hidden])'), 'View', 'By controller')).toHaveAttribute('aria-checked', 'true');
  await expect(sheet('CY-RIO-1-10').locator('.hc-controller-header')).toContainText('Stage Left');
  await expectImported('CY-RCP-1-20','Stage Left');
  await expectImported('CY-RCP-1-30','Stage Left');

  const downstream = sheet('CY-RCP-1-30');
  await downstream.locator('[data-column="model"]').last().click({ button: 'right' });
  // Clear from RCP takes the copy off at once, after a check, and leaves the master's.
  await ui.getByRole('menuitem', { name: 'Clear from RCP', exact: true }).click();
  await ui.getByRole('dialog').getByRole('button', { name: /^Clear from / }).click();
  await expect(downstream.locator('tr[data-id]')).toHaveCount(0);
  await expectImported('CY-RCP-1-20','Stage Left');
  await expect(sheet('CY-RIO-1-10').locator('[data-field="name"]')).toHaveText('Stage wide');
});
