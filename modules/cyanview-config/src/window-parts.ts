/**
 * The parts of the page Hubble's sidebar offers under Open in its own window ›, each opened in a HubDash window that
 * shows only that part, titled "Hubble - Cyanview - <title>". A part's view is its tab's own id, so it means the same
 * part after a restart, and the page asks for the same window when a link leads from one part to another.
 * Firmware is always listed: every worker can take a firmware file.
 */
export const windowParts = [
  { view: 'setup', title: 'Configuration' },
  { view: 'panel', title: 'Panel settings' },
  { view: 'firmware', title: 'Firmware' },
  { view: 'capture', title: 'Support capture' },
  { view: 'defaults', title: 'Defaults' },
  { view: 'projects', title: 'Projects' },
] as const;

export type WindowPartView = typeof windowParts[number]['view'];

/**
 * The page's tabs each part shows. Configuration took over Devices (and Network Discovery before it), Camera
 * Configuration and the REMI Matrix, with the sheets of each controller as its second view.
 */
export const windowPartTabs: Readonly<Record<WindowPartView, readonly string[]>> = {
  setup: ['setup', 'devices', 'discovery', 'assignment', 'cameras'],
  panel: ['panel'],
  firmware: ['firmware'],
  capture: ['capture'],
  defaults: ['defaults'],
  projects: ['projects'],
};

/** The part a tab belongs to, or null for a tab no part shows. */
export function windowPartOfTab(tab: string): WindowPartView | null {
  return windowParts.find(part => windowPartTabs[part.view].includes(tab))?.view ?? null;
}
