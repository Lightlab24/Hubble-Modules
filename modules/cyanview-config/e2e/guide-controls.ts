import type { FrameLocator, Locator } from '@playwright/test';

// The page's two- and three-way choices, Prep mode, Auto add and the camera counts are Hubble's own controls
// (the page kit), mounted where the page names them, with no hidden control of the page's own under them. A spec
// presses them as a person would: by the control's name and the words of the choice.

/** One choice of a Hubble segmented control: `group` is the control's name, `label` the choice's words. */
export const segmentChoice = (scope: FrameLocator | Locator, group: string, label: string) =>
  scope.getByRole('radiogroup', { name: group, exact: true }).getByRole('radio', { name: label, exact: true }).first();

/** Picks a choice of a Hubble segmented control. */
export async function pickChoice(scope: FrameLocator | Locator, group: string, label: string) {
  await segmentChoice(scope, group, label).click();
}

/** The Prep mode switch in the page's header. */
export const prepModeSwitch = (scope: FrameLocator | Locator) => scope.getByRole('switch', { name: 'Prep mode', exact: true });

/** Turns Prep mode on or off, and leaves it as it is when it already is. */
export async function setPrepMode(scope: FrameLocator | Locator, on: boolean) {
  const toggle = prepModeSwitch(scope);
  if ((await toggle.getAttribute('aria-checked')) !== String(on)) await toggle.click();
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
