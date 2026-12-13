import { expect, type FrameLocator, type Locator } from '@playwright/test';

// The page's sheets are Hubble's (the page kit's sheet): a cell holds its value as text, and Hubble's own editor opens
// over it to type in. A spec types as a person does: a click selects the cell, typing replaces what it holds (F2 or
// Enter edits it instead), and Enter, Tab or Escape ends the typing. It reads a cell by its words.

/** Hubble's editor while it is open over a cell. */
export const cellEditor = (scope: FrameLocator) => scope.locator('.hubble-spreadsheet-cell-editor:not([hidden])');

/** Selects a cell and types over what it holds, then presses `key` (Enter by default; null leaves the editor open). */
export async function typeInCell(cell: Locator, text: string, key: string | null = 'Enter') {
  await cell.click();
  const page = cell.page();
  await page.keyboard.type(text);
  if (key) await page.keyboard.press(key);
}

/** Selects a cell, opens Hubble's editor on what it holds (F2), selects all of it and types `text` in its place. */
export async function retypeCell(scope: FrameLocator, cell: Locator, text: string, key: string | null = 'Enter') {
  await cell.click();
  const page = cell.page();
  await page.keyboard.press('F2');
  await expect(cellEditor(scope)).toBeVisible();
  await page.keyboard.press('ControlOrMeta+A');
  if (text) await page.keyboard.type(text);
  else await page.keyboard.press('Backspace');
  if (key) await page.keyboard.press(key);
}

/** Empties a cell from the grid, as Delete does. */
export async function clearCell(cell: Locator) {
  await cell.click();
  await cell.page().keyboard.press('Delete');
}

/** A cell's words, as the sheet shows them (an empty cell shows none). */
export const cellText = async (cell: Locator) => (await cell.innerText()).trim();

/** Hubble's list while it is open on a choice cell, or a multi-choice cell's list of check circles. */
export const cellList = (scope: FrameLocator) => scope.locator('.hubble-multi-choice-editor [role="listbox"], .choice-cell-editor [role="listbox"]').first();

/** Picks a choice in a choice cell's list: selects the cell, opens Hubble's list with Enter, and presses the choice. */
export async function chooseInCell(scope: FrameLocator, cell: Locator, label: string) {
  await cell.click();
  await cell.page().keyboard.press('Enter');
  await scope.locator('.choice-cell-editor [role="option"]').filter({ hasText: label }).first().click();
}

/** Whether Hubble draws a cell as one that can't be changed now (its disabledReason). */
export const cellDisabled = (cell: Locator) => cell.evaluate(element => element.getAttribute('data-hubble-cell-disabled') === 'true');

/** The names a multi-choice cell shows, in order. */
export const cellChoices = async (cell: Locator) => (await cell.innerText()).trim().split(', ').filter(Boolean);

/** The cell (td) a value of a sheet sits in, or the cell itself. */
export const cellOf = (value: Locator) => value.locator('xpath=ancestor-or-self::td[1]');

/**
 * Types `text` in place of what a cell holds, as a person does with F2 and select-all, and presses `key` after it; with no
 * key Hubble's editor stays open on it, as a box kept the keyboard. `value` is the cell or a value inside it.
 */
export async function editCell(value: Locator, text: string, key: string | null = null) {
  const cell = cellOf(value);
  await cell.click();
  const page = cell.page();
  await page.keyboard.press('F2');
  await page.keyboard.press('ControlOrMeta+A');
  if (text) await page.keyboard.type(text);
  else await page.keyboard.press('Backspace');
  if (key) await page.keyboard.press(key);
}

/** A camera sheet's row by what its camera's `field` cell reads: exactly, or starting with `text` when `prefix`. */
export const cameraRow = (scope: Locator, text: string, field = 'name', prefix = false) =>
  scope.locator('xpath=.//tbody/tr[@data-id][.//*[@data-field="' + field + '"][' + (prefix ? 'starts-with(normalize-space(.),"' + text + '")' : 'normalize-space(.)="' + text + '"') + ']]');
