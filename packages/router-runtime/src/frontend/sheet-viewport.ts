import {
  mountSpreadsheetViewport,
  type SpreadsheetViewportControls,
} from "@hubble/module-sdk/spreadsheet-controls";
import {
  useEffect,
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
  | "names-destinations";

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
  /** The empty element in the sheet's toolbar that Hubble draws its zoom control in. */
  readonly slot: HTMLElement | null;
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
  useEffect(() => {
    const grid = root.current;
    const scroller = viewport.current;
    // The control has its place before the zoom is mounted, so a kept zoom opens with it.
    if (grid === null || scroller === null || slot === null) return;
    let cancelled = false;
    let mounted: SpreadsheetViewportControls | null = null;
    void mountSpreadsheetViewport({
      root: grid,
      viewport: scroller,
      sheet: name,
      zoomControl: slot,
      onZoom: (_ratio, next) => {
        if (cancelled) return;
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
      setLaid(1);
    };
  }, [root, viewport, slot, name]);
  return laid;
}
