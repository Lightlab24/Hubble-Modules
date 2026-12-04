import type { FrameLocator, Locator } from '@playwright/test';

// Since 0.6.0 the page draws its two- and three-way choices, Prep mode and the camera counts with Hubble's
// own controls (module-controls-v1), each driving the page's own one, which stays out of sight. A spec
// names the page's button, as before, and `press` clicks the Hubble control a person would click for it:
// the segment with the same words, the Prep mode switch (only when it would change), or Increase / Decrease
// Cameras. Where no Hubble control stands in for the button, it clicks the button itself.
export async function press(button: Locator) {
  const target = await button.evaluate(async element => {
    // A Hubble control mounts a moment after the page draws: wait for it rather than click what it covers.
    for (let tries = 0; element.closest('[data-guide-mirror="pending"]') && tries < 40; tries += 1) await new Promise(resolve => setTimeout(resolve, 50));
    const tag = (node: Element | null | undefined) => {
      if (!node) return null;
      const id = 'press-' + Math.random().toString(36).slice(2);
      node.setAttribute('data-e2e-press', id);
      return id;
    };
    const own = element as HTMLElement;
    const segment = own.closest('.hc-segment.cv-mirrored');
    if (segment) {
      const slot = segment.previousElementSibling;
      if (own.closest('.hc-setup-mode-control')) {
        const toggle = slot?.querySelector('[role="switch"]');
        if (toggle && (toggle.getAttribute('aria-checked') === 'true') === (own.dataset.mode === 'on')) return 'unchanged';
        return tag(toggle);
      }
      const words = own.textContent?.trim();
      return tag([...slot?.querySelectorAll('[role="radio"]') ?? []].find(radio => radio.textContent?.trim() === words || radio.getAttribute('aria-label') === words));
    }
    const count = own.closest('[data-camera-count].cv-mirrored');
    if (count && own.dataset.countStep) {
      const up = Number(own.dataset.countStep) > 0;
      return tag(count.previousElementSibling?.querySelector('[aria-label^="' + (up ? 'Increase' : 'Decrease') + '"]'));
    }
    return null;
  });
  if (target === 'unchanged') return;
  if (!target) return button.click();
  await button.locator('xpath=ancestor-or-self::html//*[@data-e2e-press="' + target + '"]').click();
}

/** Picks an option in one of the page's lists: a plain select, which opens Hubble's list. */
export async function choose(scope: FrameLocator | Locator, label: string, option: string) {
  await scope.getByRole('combobox', { name: label, exact: true }).selectOption({ label: option });
}

/** The options of one of the page's lists, by their words. */
export const listOptions = (scope: FrameLocator | Locator, label: string) => scope.getByRole('combobox', { name: label, exact: true }).locator('option');

/** The option a list shows as chosen. */
export const chosen = (select: Locator) => select.locator('option:checked');
