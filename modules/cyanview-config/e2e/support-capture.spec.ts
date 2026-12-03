import { expect, test, type Page } from '@playwright/test';

// Support capture against Simulated: only CY-RCP-1-30 "runs" 26.11.1rc4 and has the capture. The download goes to
// the preview's own folder and Show in Finder only notes the file.
const ui = (page: Page) => page.frameLocator('iframe');
async function pick(frame: ReturnType<typeof ui>, label: string, option: string) {
  await frame.getByRole('button', { name: label, exact: true }).click();
  await frame.getByRole('listbox', { name: label }).getByRole('option', { name: option, exact: true }).click();
}

test('a support capture starts after a question naming the unit, records, stops, downloads to this Mac and is shown in Finder', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await request.post('/__reset', { data: { simulated: true } });
  await page.goto('/'); const f = ui(page);
  await pick(f, 'Network range', '10.192.0.0/16');
  await f.getByRole('button', { name: 'Discover', exact: true }).click();
  await expect(f.locator('[data-role="device-sheet"] tr[data-device-found]')).toHaveCount(3);
  await f.locator('[data-action="add-all-found"]').click();
  await f.locator('[data-tab="capture"]').click();
  const row = (serial: string) => f.locator(`tr[data-capture-unit="${serial}"] td`).last();
  await expect(row('CY-RCP-1-30')).toHaveText('Can record');
  await expect(row('CY-RCP-1-20')).toHaveText('Needs firmware 26.11.1rc4 or later');
  await expect(row('CY-RIO-1-10')).toHaveText('Needs firmware 26.11.1rc4 or later');
  await expect(f.locator('[data-role="capture-heading"]')).toHaveText('Capture on CY-RCP-1-30');
  // Where each part is, so no state can be seen to move one.
  const places = () => f.locator('#hc-capture').evaluate(panel => [...panel.querySelectorAll('.cv-strip button, .cv-strip select, .cv-field, .cv-capture-progress > *, .cv-capture-file > *')].map(el => { const box = el.getBoundingClientRect(); return [Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)].join(' '); }));
  const before = await places();
  const start = f.locator('[data-action="capture-start"]'), stop = f.locator('[data-action="capture-stop"]'), download = f.locator('[data-action="capture-download"]'), reveal = f.locator('[data-action="capture-reveal"]'), remove = f.locator('[data-action="capture-delete"]');
  await expect(start).toBeEnabled();
  for (const button of [stop, download, reveal, remove]) await expect(button).toBeDisabled();
  await start.click();
  // Cancel sends nothing.
  const question = f.getByRole('alertdialog').or(f.getByRole('dialog', { name: /Start a capture/ }));
  await expect(question).toContainText('Start a capture on CY-RCP-1-30?');
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(f.locator('[data-role="capture-status"]')).toHaveText('Not started');
  await start.click();
  await f.getByRole('button', { name: 'Start capture', exact: true }).last().click();
  await expect(f.locator('[data-role="capture-status"]')).toContainText('Recording');
  await expect(stop).toBeEnabled();
  await expect(start).toBeDisabled();
  expect(await places()).toEqual(before);
  await stop.click();
  await expect(f.locator('[data-role="capture-status"]')).toContainText('Stopped by you');
  await expect(download).toBeEnabled();
  await download.click();
  await expect(f.locator('[data-role="capture-file"]')).toContainText('CY-RCP-1-30 capture-10-192-1-30.tar.gz');
  await expect(f.locator('[data-role="capture-file"]')).toContainText('Downloads › Cyanview captures');
  await reveal.click();
  await expect.poll(async () => (await (await request.get('/__inspect')).json()).revealedFiles.at(-1) ?? '').toMatch(/cyanview-preview-captures\/CY-RCP-1-30 capture-10-192-1-30\.tar\.gz$/);
  expect(await places()).toEqual(before);
  await remove.click();
  await f.getByRole('button', { name: 'Delete capture', exact: true }).last().click();
  await expect(f.locator('[data-role="capture-status"]')).toHaveText('Not started');
  await expect(start).toBeEnabled();
  expect(await places()).toEqual(before);
  expect(errors).toEqual([]);
});
