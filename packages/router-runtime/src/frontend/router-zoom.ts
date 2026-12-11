/**
 * The Router page's own zoom: the routing below the header, one router page at a time, saved
 * with the page's other preferences ("set-zoom"). Hubble's Cmd +, Cmd − and Cmd 0 zoom every
 * HubDash window together and stay Hubble's; this zoom has buttons only.
 */
export const ROUTER_ZOOM_LEVELS = Object.freeze([
  75, 90, 100, 110, 125, 150,
] as const);

export type RouterZoom = (typeof ROUTER_ZOOM_LEVELS)[number];

export const DEFAULT_ROUTER_ZOOM: RouterZoom = 100;
export const MINIMUM_ROUTER_ZOOM: RouterZoom = 75;
export const MAXIMUM_ROUTER_ZOOM: RouterZoom = 150;

export function isRouterZoom(value: unknown): value is RouterZoom {
  return ROUTER_ZOOM_LEVELS.some((level) => level === value);
}

/** The saved zoom, or 100% when what was saved is not one of the levels. */
export function routerZoom(value: unknown): RouterZoom {
  return isRouterZoom(value) ? value : DEFAULT_ROUTER_ZOOM;
}

export function stepRouterZoom(
  current: RouterZoom,
  direction: "decrease" | "increase",
): RouterZoom {
  const index = ROUTER_ZOOM_LEVELS.indexOf(current);
  const from =
    index < 0 ? ROUTER_ZOOM_LEVELS.indexOf(DEFAULT_ROUTER_ZOOM) : index;
  const next = Math.min(
    ROUTER_ZOOM_LEVELS.length - 1,
    Math.max(0, from + (direction === "increase" ? 1 : -1)),
  );
  return ROUTER_ZOOM_LEVELS[next] ?? DEFAULT_ROUTER_ZOOM;
}
