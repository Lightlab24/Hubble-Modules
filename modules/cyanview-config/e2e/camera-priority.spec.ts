import { expect, test } from '@playwright/test';
import { press } from './guide-controls.js';

// Camera Priority (asked Dec 7, 2026): "i wanted camera priority to be a switch that set all cameras ... easily, not an
// action", as a column with a switch in its header for every camera, and in Defaults, post processor priority for a new
// camera. A camera keeps it as `proc_priority`: 4 is the post processor first, 0 the camera first.
test('Camera Priority switches one camera or all of them at once, and Defaults starts new cameras on post processor priority', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await request.post('/__reset', { data: { sample: false, remi: true } });
  await page.goto('/');
  const ui = page.frameLocator('iframe');
  await expect(ui.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await ui.locator('[data-tab="assignment"]').click().then(() => press(ui.locator('.hc-panel:not([hidden]) [data-remi-view="controllers"]')));
  const group = ui.locator('[data-controller="CY-RIO-1-10"]');
  if (!await group.locator('tr[data-id]').first().isVisible()) await group.locator('[data-action="toggle-controller"]').click();
  const cell = group.locator('tr[data-id]').first().locator('td[data-column="priority"]');
  const header = group.locator('th[data-field-header="priority"]');
  const mqtt = (topic: string, value: string) => request.post('/__simulate', { data: { mqtt: { topic, value } } });
  await expect(group.locator('td[data-column="recording"]').first()).toHaveText('Stopped');
  // Nothing reported yet: nothing to switch.
  await expect(cell).toHaveText('—');
  await expect(header.getByRole('button', { name: 'All on' })).toBeDisabled();
  // As every camera on RCP 76-108 reported it: the post processor first.
  await mqtt('unit/a/camhead/status/persist/proc_priority', '4');
  await expect(cell.getByRole('button', { name: 'Off', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(header.getByRole('button', { name: 'All off' })).toHaveAttribute('aria-pressed', 'true');
  await expect(header.getByRole('button', { name: 'All on' })).toBeEnabled();

  // One camera: the switch moves at once, and the camera's report keeps it there.
  await cell.getByRole('button', { name: 'On', exact: true }).click();
  await expect(cell.getByRole('button', { name: 'On', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 300 });
  await expect(ui.locator('[data-role="toast"]')).toContainText('Camera priority on for camera 1');
  await expect(header.getByRole('button', { name: 'All on' })).toHaveAttribute('aria-pressed', 'true');

  // Every camera on the sheet from the header, without sorting the column.
  const order = await group.locator('tr[data-id]').evaluateAll(rows => rows.map(row => row.getAttribute('data-id')));
  await header.getByRole('button', { name: 'All off' }).click();
  await expect(cell.getByRole('button', { name: 'Off', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(ui.locator('[data-role="toast"]')).toContainText('Post processor priority for camera 1');
  await expect(header.getByRole('button', { name: 'All off' })).toHaveAttribute('aria-pressed', 'true');
  expect(await group.locator('tr[data-id]').evaluateAll(rows => rows.map(row => row.getAttribute('data-id')))).toEqual(order);

  // A camera that doesn't confirm puts the switch back.
  await request.post('/__simulate', { data: { mqttControls: { ndFeedback: false } } });
  await cell.getByRole('button', { name: 'On', exact: true }).click();
  await expect(ui.locator('[data-role="toast"]')).toContainText('hasn’t reported the new priority', { timeout: 10000 });
  await expect(cell.getByRole('button', { name: 'Off', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // Defaults: new cameras start on post processor priority.
  await ui.locator('[data-tab="defaults"]').click();
  const choice = ui.locator('select[data-defaults-field="camera:priority"]');
  await expect(choice).toHaveValue('post');
  await expect(choice.locator('option:checked')).toHaveText('Off · post processor has priority');
  expect(errors).toEqual([]);
});
