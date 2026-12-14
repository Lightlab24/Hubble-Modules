import { useLayoutEffect, useState, type RefObject } from "react";

/**
 * Row heights as Hubble draws them. A list row and a sheet row are Hubble's pieces, so their
 * height is Hubble's to change: a virtual list that places rows itself reads it from the page,
 * never from a number of its own, and follows when Hubble changes it.
 */

/**
 * The height of one of Hubble's list rows, from a row drawn out of sight at the end of the page:
 * hidden, inert and outside every list, so no list's keys or count include it. 0 until drawn.
 */
export function useListRowHeight(): number {
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const list = document.createElement("div");
    list.setAttribute("data-hubble-list", "");
    list.setAttribute("aria-hidden", "true");
    list.inert = true;
    list.style.position = "fixed";
    list.style.visibility = "hidden";
    list.style.pointerEvents = "none";
    list.style.insetInlineStart = "0";
    list.style.insetBlockStart = "0";
    const row = document.createElement("div");
    row.setAttribute("data-hubble-list-row", "");
    row.textContent = "\u00a0";
    list.append(row);
    document.body.append(list);
    const measure = (): void => {
      const drawn = cssPixels(row);
      if (drawn > 0)
        setHeight((current) => (same(current, drawn) ? current : drawn));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => {
      observer.disconnect();
      list.remove();
    };
  }, []);
  return height;
}

/**
 * The height of a row of one of Hubble's sheets: Hubble's published row height until a row is
 * drawn, then the drawn row's own height, read again when a row is resized.
 */
export function useSheetRowHeight(
  container: RefObject<HTMLElement | null>,
  row: string,
): number {
  // A sheet opened again starts from the height its rows had last time, not Hubble's published
  // one: where the two differ, starting from the published height drew the sheet twice.
  const [height, setHeight] = useState(
    () => lastDrawnRowHeight.get(row) ?? publishedSheetRowHeight(),
  );
  useLayoutEffect(() => {
    const element = container.current?.querySelector<HTMLElement>(row);
    if (element === null || element === undefined) return;
    const drawn = cssPixels(element);
    if (drawn <= 0) return;
    lastDrawnRowHeight.set(row, drawn);
    if (!same(height, drawn)) setHeight(drawn);
  });
  return height;
}

/** The height each kind of sheet row was last drawn at, by the selector that finds it. */
const lastDrawnRowHeight = new Map<string, number>();

function publishedSheetRowHeight(): number {
  const value = Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue(
      "--hubble-sheet-row-height",
    ),
  );
  return Number.isFinite(value) && value > 0 ? value : 1;
}

/**
 * An element's height in its own CSS pixels. The computed height is not scaled by a zoom on an
 * ancestor (Hubble's zoom on the sheet), so it matches the `top` and `height` this page writes.
 */
function cssPixels(element: HTMLElement): number {
  const value = Number.parseFloat(getComputedStyle(element).height);
  return Number.isFinite(value) ? value : 0;
}

const same = (a: number, b: number): boolean => Math.abs(a - b) < 0.01;
