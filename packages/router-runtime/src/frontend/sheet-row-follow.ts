import { useMemo, useRef, type RefObject } from "react";

import type { SpreadsheetAddress } from "@hubble/module-sdk/spreadsheet-controls";

/**
 * Following the active cell on a sheet that draws only the rows near its view: Routes as
 * Destinations and Salvos as Destinations. Hubble shows a cell a key moved to only when it is
 * drawn, and opens a cell the page has not drawn only once the page has drawn it (`revealCell`):
 * these say where to scroll and when.
 */

/** Where a row sits in the sheet's scroll, in the scroll's own pixels. */
export interface SheetRowPlace {
  /** The row's place among the sheet's rows, from 0. */
  readonly index: number;
  /** One row's height as laid out: the drawn row height times the zoom. */
  readonly rowSize: number;
  readonly scrollTop: number;
  /** The height the rows are shown in: the view's height less the pinned headings. */
  readonly rowsShown: number;
}

/**
 * The scroll that shows the row whole, moving as little as it can (to its top when it is above
 * the rows shown, to its bottom when below), or null when it is shown whole already.
 */
export function rowRevealScrollTop({
  index,
  rowSize,
  scrollTop,
  rowsShown,
}: SheetRowPlace): number | null {
  if (index < 0 || !(rowSize > 0)) return null;
  const top = index * rowSize;
  if (top < scrollTop) return top;
  if (top + rowSize > scrollTop + rowsShown)
    return Math.max(0, top + rowSize - Math.max(rowSize, rowsShown));
  return null;
}

/** Whether a drawn row is wholly out of the rows shown: above the pinned headings' foot or below the view. */
export function rowWhollyHidden(
  row: { readonly top: number; readonly bottom: number },
  shown: { readonly top: number; readonly bottom: number },
): boolean {
  return row.bottom <= shown.top || row.top >= shown.bottom;
}

/**
 * The sheet's `onSelection`: the view follows the cell a key moved to when its row is not drawn
 * or is wholly out of view. To the active cell when it is another cell than last time; to the
 * end of the range when the active cell stays (Shift and an arrow) or a drag ended. A row that is
 * drawn and shown, if only in part, is left to Hubble, which shows a drawn cell after a key: so a
 * press, whose row is in view, and a Shift-press, whose range ends under the pointer while the
 * active cell stays far away on purpose, never move the view.
 */
export function sheetSelectionFollower(page: {
  readonly hidden: (rowId: string) => boolean;
  readonly reveal: (rowId: string) => void;
}): (
  address?: SpreadsheetAddress,
  range?: { readonly end: SpreadsheetAddress; readonly dragged?: boolean },
) => void {
  let last: SpreadsheetAddress | null = null;
  return (address, range) => {
    const moved =
      address !== undefined &&
      (last === null ||
        last.rowId !== address.rowId ||
        last.columnId !== address.columnId);
    last = address ?? null;
    if (address === undefined) return;
    const target =
      moved && range?.dragged !== true ? address.rowId : range?.end.rowId;
    if (target !== undefined && page.hidden(target)) page.reveal(target);
  };
}

/**
 * `revealCell` and `onSelection` for one of the Destinations sheets. `rowIds` and `rowSize` are
 * read when called (the sheet's controls are mounted once): the rows in their order, and one
 * row's height times the zoom the grid is laid out at.
 */
export function useSheetRowFollow({
  viewport,
  grid,
  rowIds,
  rowSize,
}: {
  readonly viewport: RefObject<HTMLElement | null>;
  readonly grid: RefObject<HTMLElement | null>;
  readonly rowIds: readonly string[];
  readonly rowSize: number;
}): {
  readonly revealCell: (address: SpreadsheetAddress) => void;
  readonly onSelection: ReturnType<typeof sheetSelectionFollower>;
} {
  const latest = useRef({ rowIds, rowSize });
  latest.current = { rowIds, rowSize };
  return useMemo(() => {
    const headSize = (): number =>
      grid.current?.querySelector("thead")?.getBoundingClientRect().height ??
      0;
    const reveal = (rowId: string): void => {
      const view = viewport.current;
      if (view === null) return;
      const next = rowRevealScrollTop({
        index: latest.current.rowIds.indexOf(rowId),
        rowSize: latest.current.rowSize,
        scrollTop: view.scrollTop,
        rowsShown: view.clientHeight - headSize(),
      });
      if (next !== null && next !== view.scrollTop)
        view.scrollTo({ top: next, behavior: "instant" });
    };
    const hidden = (rowId: string): boolean => {
      const view = viewport.current;
      const cell = grid.current?.querySelector(
        `[data-hubble-row="${CSS.escape(rowId)}"]`,
      );
      if (view === null || cell === null || cell === undefined) return true;
      const frame = view.getBoundingClientRect();
      const head = grid.current?.querySelector("thead")?.getBoundingClientRect();
      const box = cell.getBoundingClientRect();
      return rowWhollyHidden(box, {
        top: Math.max(frame.top, head?.bottom ?? frame.top),
        bottom: frame.top + view.clientTop + view.clientHeight,
      });
    };
    return {
      revealCell: ({ rowId }: SpreadsheetAddress) => {
        reveal(rowId);
      },
      onSelection: sheetSelectionFollower({ hidden, reveal }),
    };
  }, [grid, viewport]);
}
