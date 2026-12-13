import { expect, test } from '@playwright/test';
import { pickChoice } from './guide-controls.js';

// Priority (asked Dec 7, 2026): "i wanted camera priority to be a switch that set all cameras ... easily, not an action",
// then "it should just be a switch for the user, which has priority camera or post": a Camera | Post switch per camera
// (Hubble's segmented cell), All Camera | Post in the column's header (Hubble's switch), and in Defaults, Post for a new camera. A camera keeps it as
// `proc_priority`: 4 is the post processor first, 0 the camera first.
test('Priority switches one camera or all of them between Camera and Post at once, and Defaults starts new cameras on Post', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await request.post('/__reset', { data: { sample: false, remi: true } });
  await page.goto('/');
  const ui = page.frameLocator('iframe');
  await expect(ui.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await ui.locator('[data-tab="assignment"]').click().then(() => pickChoice(ui.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  const group = ui.locator('[data-controller="CY-RIO-1-10"]');
  if (!await group.locator('tr[data-id]').first().isVisible()) await group.locator('[data-action="toggle-controller"]').click();
  const cell = group.locator('tr[data-id]').first().locator('td[data-column="priority"]');
  const header = group.locator('th[data-field-header="priority"]');
  const mqtt = (topic: string, value: string) => request.post('/__simulate', { data: { mqtt: { topic, value } } });
  await expect(group.locator('td[data-column="recording"]').first()).toHaveText('Stopped');
  const all = (name: string) => header.getByRole('radiogroup', { name: 'All' }).getByRole('radio', { name, exact: true });
  // Nothing reported yet: nothing to switch, and the cell is Hubble's empty dash.
  await expect(cell.getByRole('radio')).toHaveCount(0);
  await expect(cell.locator('[data-hubble-cell-empty]')).toHaveCount(1);
  await expect(all('Camera')).toBeDisabled();
  // As every camera on RCP 76-108 reported it: the post processor first.
  await mqtt('unit/a/camhead/status/persist/proc_priority', '4');
  await expect(cell.getByRole('radio', { name: 'Post', exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(all('Post')).toHaveAttribute('aria-checked', 'true');
  await expect(all('Camera')).toBeEnabled();

  // One camera: the switch moves at once, and the camera's report keeps it there.
  await cell.getByRole('radio', { name: 'Camera', exact: true }).click();
  await expect(cell.getByRole('radio', { name: 'Camera', exact: true })).toHaveAttribute('aria-checked', 'true', { timeout: 300 });
  await expect(ui.locator('[data-hubble-toasts]')).toContainText('Camera has priority on camera 1');
  await expect(all('Camera')).toHaveAttribute('aria-checked', 'true');

  // Every camera on the sheet from the header, without sorting the column.
  const order = await group.locator('tr[data-id]').evaluateAll(rows => rows.map(row => row.getAttribute('data-id')));
  await all('Post').click();
  await expect(cell.getByRole('radio', { name: 'Post', exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(ui.locator('[data-hubble-toasts]')).toContainText('Post has priority on camera 1');
  await expect(all('Post')).toHaveAttribute('aria-checked', 'true');
  expect(await group.locator('tr[data-id]').evaluateAll(rows => rows.map(row => row.getAttribute('data-id')))).toEqual(order);

  // A camera that doesn't confirm puts the switch back.
  await request.post('/__simulate', { data: { mqttControls: { ndFeedback: false } } });
  await cell.getByRole('radio', { name: 'Camera', exact: true }).click();
  await expect(ui.locator('[data-hubble-toasts]')).toContainText('hasn’t reported the new priority', { timeout: 10000 });
  await expect(cell.getByRole('radio', { name: 'Post', exact: true })).toHaveAttribute('aria-checked', 'true');

  // Defaults: new cameras start on Post.
  await ui.locator('[data-tab="defaults"]').click();
  const choice = ui.locator('select[data-defaults-field="camera:priority"]');
  await expect(choice).toHaveValue('post');
  await expect(choice.locator('option:checked')).toHaveText('Post · the post processor has priority');
  expect(errors).toEqual([]);
});
