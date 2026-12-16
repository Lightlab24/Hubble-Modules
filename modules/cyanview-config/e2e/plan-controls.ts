import { expect, type FrameLocator } from '@playwright/test';

/** Finds the module's own simulated controllers with Discover and adds all three as spares, then makes RCPs of the two that are. */
export async function addSimulatedRig(f: FrameLocator) {
  await f.locator('[data-part-head="devices"] [data-action="add-controller"]').click();
  await f.getByRole('button', { name: 'Discover', exact: true }).click();
  await expect(f.locator('[data-role="add-found"] [data-add]')).toHaveCount(3);
  await f.getByRole('button', { name: 'Done', exact: true }).last().click();
  await f.locator('[data-action="add-all-found"]').click();
  await expect(f.locator('[data-role="devices-part-summary"]')).toContainText('3 controllers');
  for (const serial of ['1-20', '1-30']) {
    await f.locator('tr[data-device-row$="' + serial + '"] [data-action="assign-camera"]').click();
    await f.locator('.cv-option', { hasText: 'Added to REMI' }).click();
    await f.getByRole('button', { name: /^Assign as RCP/ }).or(f.getByRole('button', { name: /^Clear and assign as RCP/ })).click();
  }
}
/**
 * Adds a controller by its serial in the Add window and says what it is for: a line of the Assign window, by its words.
 * Left out, a RIO is a spare and an RCP is the next one.
 */
export async function addController(f: FrameLocator, serial: string, existing?: 'Clear' | 'Keep', to?: string) {
  await f.locator('[data-part-head="devices"] [data-action="add-controller"]').click();
  await f.locator('[data-role="add-address"]').fill(serial);
  await f.locator('[data-look]').click();
  await expect(f.locator('.cv-option').first()).toBeVisible();
  if (existing) await f.getByRole('radio', { name: new RegExp('^' + existing + ' ') }).click();
  const news = f.locator('.cv-option', { hasText: 'Added to REMI' });
  await (to ? f.locator('.cv-option', { hasText: to }).first() : await news.count() ? news : f.locator('.cv-option', { hasText: 'Spare' })).click();
  await f.getByRole('button', { name: /^(Clear and )?(assign|add) /i }).last().click();
  await expect(f.locator('tr[data-device-row$="' + serial + '"]')).toBeVisible();
}
export async function pickMaster(f: FrameLocator, name: RegExp) {
  await f.locator('[data-action="pick-master"]').click();
  await f.getByRole('menuitem', { name }).click();
}
