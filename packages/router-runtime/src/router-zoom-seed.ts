/**
 * The Router zoom an earlier version saved, carried over once (owner decision 35).
 *
 * Until each sheet zoomed on its own (decision 17), the Router page had one zoom of its own for
 * everything below its header, part windows included, 75 to 150% in six steps, saved in the
 * workspace's "router-view" document as `zoom` (in percent). Each sheet's zoom is Hubble's now,
 * kept on this Mac under the sheet's name (Matrix, Destinations, a salvo's sheets, the Names
 * tab's), and never in a workspace. So the page reads the old zoom once more and hands it to
 * Hubble for all seven names, shown or not (frontend/zoom-seed.ts): Hubble keeps it for each
 * sheet with no zoom of its own kept, so each opens at the old percentage, now or in a later
 * opening, in any window of the page. Once Hubble has kept it, the page asks the module to take
 * `zoom` out of the document (`zoom-seeded`), so no later opening seeds again and the field does
 * not stay in the workspace or its exports. Another Mac that opens the workspace after that opens
 * each sheet at 100%: the kept zoom is this Mac's, and the old field is gone.
 *
 * The two zooms match as closely as they can: a sheet opens at the very percentage the page was
 * at, and the old six (75, 90, 100, 110, 125 and 150%) are all stops of Hubble's zoom control, so
 * − and + go on from it. The old zoom also made the page's strips and buttons larger; Hubble's
 * zoom is the sheet's only, so they stay at 100%. A `zoom` that is not one of the six was read as
 * 100% by the old page and seeds nothing, as does 100%, but it is still taken out.
 */

/** The Router zoom's steps in the versions that had it, in percent. */
export const OLD_ROUTER_ZOOM_LEVELS = Object.freeze([
  75, 90, 100, 110, 125, 150,
] as const);

const isDocument = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The zoom each sheet opens at once, from a "router-view" document an earlier version saved: the
 * old percentage as a ratio (1.25 for 125%), 1 for a `zoom` that seeds nothing, and null when the
 * document has no `zoom`.
 */
export function routerZoomSeed(view: unknown): number | null {
  if (!isDocument(view) || !Object.hasOwn(view, "zoom")) return null;
  const zoom = view.zoom;
  return OLD_ROUTER_ZOOM_LEVELS.some((level) => level === zoom)
    ? (zoom as number) / 100
    : 1;
}

/** The "router-view" document without the old `zoom`, or null when it has none to take out. */
export function withoutRouterZoom(
  view: unknown,
): Record<string, unknown> | null {
  if (!isDocument(view) || !Object.hasOwn(view, "zoom")) return null;
  const { zoom: _old, ...rest } = view;
  return rest;
}
