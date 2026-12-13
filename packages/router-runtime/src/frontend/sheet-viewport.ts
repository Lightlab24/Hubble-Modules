import {
  mountSpreadsheetViewport,
  prepareSpreadsheetRuntime,
  type SpreadsheetViewportControls,
} from "@hubble/module-sdk/spreadsheet-controls";
import {
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

/** What each of the Router page's sheets is called when Hubble keeps its zoom. */
export type RouterSheetName =
  | "routes"
  | "salvo"
  | "names-sources"
  | "names-destinations"
  | "names-levels";
/** What the Matrix is called when Hubble keeps its zoom: on Routes, and in a salvo (MatrixView). */
export type RouterMatrixSheetName = "matrix" | "salvo-matrix";

/** Each name once, and no name the page does not use: the compiler holds the list to the two types. */
const sheetNames = {
  matrix: true,
  routes: true,
  "salvo-matrix": true,
  salvo: true,
  "names-sources": true,
  "names-destinations": true,
  "names-levels": true,
} as const satisfies Record<RouterSheetName | RouterMatrixSheetName, true>;

/**
 * Every name the Router page keeps a sheet's zoom under, in every window of the page: the names
 * an earlier version's Router zoom seeds (zoom-seed.ts).
 */
export const ROUTER_SHEET_NAMES = Object.freeze(
  Object.keys(sheetNames) as (RouterSheetName | RouterMatrixSheetName)[],
);

/**
 * Loads Hubble's sheet runtime when the page starts, before any sheet is shown. Loaded, a sheet's
 * zoom mounts in the commit that draws the sheet, so a sheet kept at another zoom is drawn at it
 * from its first frame, after a switch from Patch or another tab too; and Hubble asks HubDash for
 * the kept zooms as the runtime loads. The Button Matrix settings page, which has no sheet, does
 * not call it, so it does not fetch and run the runtime.
 */
export function prepareSheetViewports(): void {
  prepareSpreadsheetRuntime();
}

/**
 * Hubble's pan and zoom on one of the page's sheets (owner decision 17), in place of the Router
 * zoom the page drew itself. A pinch or Control-scroll zooms the sheet about the pointer, Hubble
 * draws its zoom control (−, the percentage that puts the sheet back to 100%, +) in `slot`, and
 * keeps the zoom on this Mac under the sheet's name, so the sheet opens at it again, in every
 * window of the page. A pan stops at the sheet's end.
 *
 * Returns the zoom the grid is laid out at: the sheet draws only the rows in view, and works
 * them out in laid-out pixels (a row is `rowHeight × laid` of the scroll).
 */
export function useSheetViewport({
  root,
  viewport,
  slot,
  name,
  onZoom,
  onError,
}: {
  readonly root: RefObject<HTMLElement | null>;
  readonly viewport: RefObject<HTMLElement | null>;
  /**
   * The empty element in the sheet's toolbar that Hubble draws its zoom control in: a ref, set in
   * the same commit as the sheet, so the zoom mounts in it before the sheet is first drawn.
   */
  readonly slot: RefObject<HTMLElement | null>;
  /** The sheet's name on the page: Hubble keeps its zoom under it. */
  readonly name: RouterSheetName;
  /** The grid was laid out at a new zoom: draw what depends on where its cells are. */
  readonly onZoom: (laid: number) => void;
  readonly onError: (message: string) => void;
}): number {
  const [laid, setLaid] = useState(1);
  const latest = useRef({ onZoom, onError });
  useLayoutEffect(() => {
    latest.current = { onZoom, onError };
  });
  // Mounted in the commit that draws the sheet, not after it is painted: Hubble lays a kept zoom out
  // in the next frame, so the sheet's first frame is at its zoom, not at 100%.
  useLayoutEffect(() => {
    const grid = root.current;
    const scroller = viewport.current;
    const control = slot.current;
    // The control has its place before the zoom is mounted, so a kept zoom opens with it.
    if (grid === null || scroller === null || control === null) return;
    let cancelled = false;
    let mounted: SpreadsheetViewportControls | null = null;
    // The sheet's region keeps its headings and two rows at the zoom they are laid out at
    // (router.css), so a sheet zoomed in is not cut to its headings and one row in a short window.
    // Written as Hubble lays the zoom out, not after React draws again, so the region has its height
    // in the same frame as the rows.
    const region = scroller.closest<HTMLElement>(".router-list-frame");
    void mountSpreadsheetViewport({
      root: grid,
      viewport: scroller,
      sheet: name,
      zoomControl: control,
      onZoom: (_ratio, next) => {
        if (cancelled) return;
        region?.style.setProperty("--router-sheet-zoom", String(next));
        setLaid(next);
        latest.current.onZoom(next);
      },
    }).then(
      (controls) => {
        if (cancelled) {
          controls.dispose();
          return;
        }
        mounted = controls;
      },
      (error: unknown) => {
        if (!cancelled)
          latest.current.onError(
            `Sheet zoom unavailable: ${error instanceof Error ? error.message : String(error)}`,
          );
      },
    );
    return () => {
      cancelled = true;
      // Back to 100% with the control taken away; a zoom changed just now is kept all the same.
      mounted?.dispose();
      region?.style.removeProperty("--router-sheet-zoom");
      setLaid(1);
    };
  }, [root, viewport, slot, name]);
  return laid;
}
