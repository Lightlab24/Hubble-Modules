import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  mountSidePanel,
  type MountedSidePanel,
} from "@hubble/module-sdk/page-kit";

import type {
  SpreadsheetAddress,
  SpreadsheetControls,
} from "@hubble/module-sdk/spreadsheet-controls";

import {
  matrixAddressOf,
  matrixColumnId,
  matrixRowId,
  type MatrixMark,
} from "./matrix-model.js";

/**
 * The Matrix view's pieces of Hubble's page kit (module-page-kit-v1), in one place:
 *
 * 1. A crosspoint column: `data-hubble-crosspoint` on each source's heading and cells, the name
 *    standing over the number in the heading (`CrosspointHeading`), one mark in a cell
 *    (`CrosspointMark`), 28px wide (`--hubble-sheet-crosspoint-width`). A press on a crosspoint is
 *    the sheet controls' `onCellAction`.
 * 2. Short rows: `data-hubble-sheet-rows="short"` on the grid (MATRIX_SHEET_MARKS), 30px.
 * 3. The Levels panel, docked at the right of the view's body and pushing the sheet
 *    (`useDockedPanel`, the kit's `mountSidePanel({ dock: true })`).
 * 4. The destinations one press is for, read from the kit's selection (`pressedDestinations`),
 *    with the kit's Shift-press (`onCellAction(address, { range: true })`) among them.
 *
 * The legend under the levels pictures each mark outside the sheet, where the kit draws none, so
 * its small pictures stay the module's own (`MatrixMarkPicture`, data-hubble-own).
 */

/** The crosspoint column's width, as the kit draws it (`--hubble-sheet-crosspoint-width`). */
export const MATRIX_CROSSPOINT_WIDTH = 28;

/** The marks the Matrix grid carries. */
export const MATRIX_SHEET_MARKS: Readonly<Record<string, string>> = Object.freeze({
  "data-hubble-sheet-rows": "short",
});

/** A source's heading: its name standing over its number, or the number alone when compact. */
export function CrosspointHeading({
  name,
  number,
  compact,
}: {
  readonly name: string;
  readonly number: number;
  readonly compact: boolean;
}): React.JSX.Element {
  return (
    <>
      {compact ? null : <span data-hubble-crosspoint-name>{name}</span>}
      <span data-hubble-crosspoint-number>{number}</span>
    </>
  );
}

/** The kit's mark for each of the view's marks; a route on its way is drawn as staged. */
const KIT_MARK: Record<MatrixMark, string> = {
  full: "on",
  half: "some",
  staged: "staged",
  sending: "staged",
  ring: "leaving",
  failed: "failed",
};

/** One crosspoint's mark, with its state in words for assistive technology. */
export function CrosspointMark({
  mark,
  words,
}: {
  readonly mark: MatrixMark;
  readonly words: string;
}): React.JSX.Element {
  return <span data-hubble-crosspoint-mark={KIT_MARK[mark]}>{words}</span>;
}

/**
 * A panel docked at the right of `root` (the view's body), pushing the sheet beside it: the kit's
 * side panel. `open` is the page's; the panel reports each fold and unfold through
 * `onOpenChange`, its heading folds it, and `opener` (the toolbar's Levels button) unfolds it.
 * The page's content is drawn into the panel's body and footer through portals. At 760px wide and
 * under, the kit lays it over the sheet instead.
 */
export function useDockedPanel({
  root,
  opener,
  title,
  width,
  open,
  onOpenChange,
  onError,
  body,
  footer,
  enabled,
}: {
  readonly root: React.RefObject<HTMLElement | null>;
  readonly opener: React.RefObject<HTMLElement | null>;
  readonly title: string;
  readonly width: number;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onError: (message: string) => void;
  readonly body: ReactNode;
  readonly footer?: ReactNode;
  /** False where there is no panel, such as a router with one level. */
  readonly enabled: boolean;
}): ReactNode {
  const [bodyElement] = useState(() => {
    const element = document.createElement("div");
    element.className = "router-matrix-dock-body";
    element.dataset.tourTarget = "levels-panel";
    return element;
  });
  const [footerElement] = useState(() => {
    const element = document.createElement("div");
    element.className = "router-matrix-dock-footer";
    return element;
  });
  const panel = useRef<MountedSidePanel | null>(null);
  const latest = useRef({ title, open, onOpenChange, onError });
  useLayoutEffect(() => {
    latest.current = { title, open, onOpenChange, onError };
  });
  const hasFooter = footer !== undefined && footer !== null;
  useLayoutEffect(() => {
    const region = root.current;
    if (!enabled || region === null) return;
    let mounted: MountedSidePanel;
    try {
      mounted = mountSidePanel({
        root: region,
        dock: true,
        width,
        open: latest.current.open,
        title: () => latest.current.title,
        body: bodyElement,
        ...(hasFooter ? { footer: footerElement } : {}),
        ...(opener.current === null ? {} : { opener: opener.current }),
        onOpenChange: (next) => {
          if (next !== latest.current.open) latest.current.onOpenChange(next);
        },
        onError: (error) => {
          latest.current.onError(error.message);
        },
      });
    } catch (error) {
      latest.current.onError(
        `Levels to change unavailable: ${error instanceof Error ? error.message : String(error)}`,
      );
      return;
    }
    panel.current = mounted;
    return () => {
      panel.current = null;
      mounted.dispose();
    };
  }, [bodyElement, enabled, footerElement, hasFooter, opener, root, width]);
  // The page's open state wins: a change of it opens or folds the panel.
  useEffect(() => {
    const mounted = panel.current;
    if (mounted === null || mounted.isOpen() === open) return;
    if (open) mounted.open();
    else mounted.close();
  }, [open]);
  useEffect(() => {
    panel.current?.update();
  }, [title]);
  if (!enabled) return null;
  return (
    <>
      {createPortal(body, bodyElement)}
      {hasFooter ? createPortal(footer, footerElement) : null}
    </>
  );
}

/** The chevron the toolbar's Levels button shows: toward where the panel goes. */
export function FoldChevron({
  open,
}: {
  readonly open: boolean;
}): React.JSX.Element {
  return open ? (
    <ChevronRight aria-hidden="true" size={14} />
  ) : (
    <ChevronLeft aria-hidden="true" size={14} />
  );
}

/**
 * How the kit pressed a crosspoint: `range` is `onCellAction`'s `{ range: true }` (Hubble
 * 5d041bfc), a pointer press with Shift held, released on the crosspoint it went down on, after
 * Hubble extended the selection from the active crosspoint to it.
 */
export interface MatrixCrosspointPress {
  readonly range?: boolean;
  /** A crosspoint a drag crossed (the sheet mounted with `crosspointDrag: "press"`). */
  readonly drag?: boolean;
}

/**
 * The destinations a press on `destination`/`source` stages that source on, in the sheet's order,
 * or null for that crosspoint alone.
 *
 * Enter or Space on a selection in one source column, with the pressed crosspoint in it, is for
 * every selected row; a selection over several columns is for the pressed crosspoint alone. A
 * Shift-press (`range`, forwarded from onCellAction by MatrixView) is for every selected row in the
 * pressed crosspoint's column, whatever columns the selection spans (a Shift-press from a
 * crosspoint in another column).
 */
export function pressedDestinations(
  controls: SpreadsheetControls | null,
  destination: number,
  source: number,
  press?: MatrixCrosspointPress,
): readonly number[] | null {
  const selection =
    controls !== null && typeof controls.selection === "function"
      ? controls.selection()
      : undefined;
  if (selection === undefined || selection.rows.length < 2) return null;
  if (!selection.rows.includes(matrixRowId(destination))) return null;
  const column = matrixColumnId(source);
  if (
    press?.range !== true &&
    !selection.cells.every(({ columnId }) => columnId === column)
  )
    return null;
  return selection.rows.flatMap((rowId) => {
    const address = matrixAddressOf(rowId, column);
    return address === null ? [] : [address.destination];
  });
}

/**
 * Whether a crosspoint press reaches the page. A Shift-press (`range`) on a Matrix without ranges
 * (Salvos as Matrix, `rangePress` off) only selects, as it did before Hubble told it as a range
 * press: pressing the one crosspoint there added one route to the salvo where the operator saw
 * every row of the range selected (review of round 9b). Ranges on Salvos are the owner's call.
 */
export function matrixTakesPress(
  rangePress: boolean,
  press?: MatrixCrosspointPress,
): boolean {
  return rangePress || press?.range !== true;
}

/**
 * The Matrix's `onSelection`: the readout follows the active crosspoint Hubble reports, and the
 * view scrolls to it when it is another crosspoint than the one before. Hubble reports it also
 * when it stays where it was (Shift and an arrow, a Shift-press growing the range from it):
 * scrolled to then, a Shift-press below an active crosspoint out of view pulled the crosspoint
 * pressed out from under the pointer, which came up on another cell and pressed nothing. When it
 * stays, the view scrolls to the end of the range Hubble passes with it (Hubble 0bd380ad): the
 * crosspoint Shift and an arrow moved to, which the Matrix may not have drawn, so Hubble cannot
 * show it, or the active crosspoint again after an arrow that cannot move. On a Shift-press the
 * end is the crosspoint under the pointer, so the view stays.
 */
export function matrixSelectionFollower(page: {
  readonly setActive: (active: { destination: number; source: number } | null) => void;
  readonly setPointed: (pointed: null) => void;
  readonly reveal: (destination: number, source: number) => void;
}): (
  address?: SpreadsheetAddress,
  range?: { readonly end: SpreadsheetAddress },
) => void {
  let last: { readonly destination: number; readonly source: number } | null = null;
  return (address, range) => {
    const next =
      address === undefined
        ? null
        : matrixAddressOf(address.rowId, address.columnId);
    const moved =
      next !== null &&
      (last === null ||
        last.destination !== next.destination ||
        last.source !== next.source);
    last = next;
    page.setActive(next);
    // The keyboard moved: the readout follows it until the pointer moves again.
    page.setPointed(null);
    if (moved) page.reveal(next.destination, next.source);
    else if (next !== null && range !== undefined) {
      const end = matrixAddressOf(range.end.rowId, range.end.columnId);
      if (end !== null) page.reveal(end.destination, end.source);
    }
  };
}
