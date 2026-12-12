import { expect, type FrameLocator } from '@playwright/test';

// The Defaults tab's two tables are Hubble's sheets (ui-defaults-grid.js): Device defaults, a row per kind, and Camera
// models, a row per model. A cell holds its value as text, and an empty one shows what empty means in Hubble's quieter,
// inherited text. A spec types in them as a person does, with Hubble's editor, and picks a model from Hubble's list.

export const defaultsTab = (f: FrameLocator) => f.locator('#hc-defaults');
/** A cell of Device defaults: `kind` is RCP, RIO or Gateway; `column` is name, lan or mask. */
export const deviceDefault = (f: FrameLocator, kind: string, column: string) =>
  f.locator('[data-defaults-grid="devices"] td[data-hubble-row="' + kind + '"][data-hubble-column="' + column + '"]');
export const modelRows = (f: FrameLocator) => f.locator('[data-defaults-grid="types"] tbody tr[data-defaults-type]');
/** A cell of the Camera models row whose model is `model` (or the row at `model`, counted from 0). */
export const modelCell = (f: FrameLocator, model: string | number, column: string) =>
  (typeof model === 'number' ? modelRows(f).nth(model) : modelRows(f).filter({ has: f.locator('td[data-hubble-column="model"]').getByText(model, { exact: true }) }))
    .locator('td[data-hubble-column="' + column + '"]');

/** Selects a cell, types over what it holds and presses Enter. An empty text empties the cell (Delete). */
export async function typeDefault(f: FrameLocator, cell: ReturnType<typeof deviceDefault>, text: string) {
  await cell.click();
  const page = cell.page();
  if (text) { await page.keyboard.type(text); await page.keyboard.press('Enter'); }
  else await page.keyboard.press('Delete');
}

/** Adds a camera model row and picks its model in Hubble's list, which the new row opens. */
export async function addModel(f: FrameLocator, model: string) {
  const before = await modelRows(f).count();
  await defaultsTab(f).getByRole('button', { name: 'Add a camera model' }).click();
  await expect(modelRows(f)).toHaveCount(before + 1);
  await f.getByRole('dialog', { name: 'Select Camera model' }).getByRole('option', { name: model, exact: true }).click();
  await expect(modelCell(f, before, 'model')).toHaveText(model);
}

/** Picks another model for a row, in Hubble's list on its Camera model cell. */
export async function pickModel(f: FrameLocator, row: string | number, model: string) {
  await modelCell(f, row, 'model').click();
  await f.locator('body').press('Enter');
  await f.getByRole('dialog', { name: 'Select Camera model' }).getByRole('option', { name: model, exact: true }).click();
}

/** What a cell shows, and whether it is its own value (false: the words for an empty one, in inherited text). */
export async function expectDefault(cell: ReturnType<typeof deviceDefault>, text: string, own = true) {
  await expect(cell).toHaveText(text);
  if (own) await expect(cell).not.toHaveAttribute('data-hubble-cell-inherited', 'true');
  else await expect(cell).toHaveAttribute('data-hubble-cell-inherited', 'true');
}
