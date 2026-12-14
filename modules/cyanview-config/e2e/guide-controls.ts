import type { FrameLocator, Locator } from '@playwright/test';

// The page's two- and three-way choices, Auto add and the camera counts are Hubble's own controls
// (the page kit), mounted where the page names them, with no hidden control of the page's own under them. A spec
// presses them as a person would: by the control's name and the words of the choice.

/** One choice of a Hubble segmented control: `group` is the control's name, `label` the choice's words. */
export const segmentChoice = (scope: FrameLocator | Locator, group: string, label: string) =>
  scope.getByRole('radiogroup', { name: group, exact: true }).getByRole('radio', { name: label, exact: true }).first();

/** Picks a choice of a Hubble segmented control. */
export async function pickChoice(scope: FrameLocator | Locator, group: string, label: string) {
  await segmentChoice(scope, group, label).click();
}

/** Adds one camera with the Cameras stepper of a sheet (`sheet` is its [data-controller] element). */
export async function oneMoreCamera(sheet: Locator) {
  const id = await sheet.getAttribute('data-controller');
  await sheet.locator('xpath=ancestor-or-self::html//*[@data-control="camera-count" and @data-control-id="' + id + '"]').getByRole('button', { name: 'Increase Cameras', exact: true }).click();
}

/** Picks an option in one of the page's lists: a plain select, which opens Hubble's list. */
export async function choose(scope: FrameLocator | Locator, label: string, option: string) {
  await scope.getByRole('combobox', { name: label, exact: true }).selectOption({ label: option });
}

/** The options of one of the page's lists, by their words. */
export const listOptions = (scope: FrameLocator | Locator, label: string) => scope.getByRole('combobox', { name: label, exact: true }).locator('option');

/** The option a list shows as chosen. */
export const chosen = (select: Locator) => select.locator('option:checked');

// Configuration's Controller lane: Type and Device are drop-downs in their cells, opened as any choice cell is.
/** Hubble's list while it is open on a camera's Type cell. */
export const typeList = (scope: FrameLocator) => scope.getByRole('dialog', { name: 'Select Type' });
/** Hubble's list while it is open on a camera's Device cell. */
export const deviceList = (scope: FrameLocator) => scope.getByRole('dialog', { name: 'Select Device' });
/** Picks a camera's Type: RIO, RCP, Master or Not set. `row` is the camera's row on Configuration. */
export async function pickType(scope: FrameLocator, row: Locator, type: 'RIO' | 'RCP' | 'Master' | 'Not set') {
  await row.locator('[data-column="sourceType"]').click({ position: { x: 4, y: 6 } });
  await row.page().keyboard.press('Enter');
  await typeList(scope).getByRole('option', { name: type, exact: true }).click();
}
/** Picks a camera's Device by its words in the list. */
export async function pickDevice(scope: FrameLocator, row: Locator, label: string | RegExp) {
  await row.locator('[data-column="source"]').click({ position: { x: 4, y: 6 } });
  await row.page().keyboard.press('Enter');
  await deviceList(scope).getByRole('option', { name: label, ...(typeof label === 'string' ? { exact: true } : {}) }).first().click();
}
