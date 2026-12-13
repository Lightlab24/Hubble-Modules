// Routes and Salvos as Destinations draw only the rows near the view. With the active cell's row
// scrolled out of the drawn rows, a typed key opened nothing (Hubble asks the page to draw it with
// revealCell) and an arrow key moved the selection where the view did not follow (the page scrolls
// from onSelection). These are the rules the two sheets follow.
import { describe, expect, it } from "vitest";

import {
  rowRevealScrollTop,
  rowWhollyHidden,
  sheetSelectionFollower,
} from "../src/frontend/sheet-row-follow.js";

const cell = (row: number, column = "level:1") => ({
  rowId: String(row),
  columnId: column,
});

describe("rowRevealScrollTop", () => {
  // 40 rows of 22px, 400px of rows shown: the view at the end shows rows 22 to 39.
  const end = { rowSize: 22, scrollTop: 480, rowsShown: 400 };

  it("scrolls up to the top of a row above the rows shown", () => {
    expect(rowRevealScrollTop({ ...end, index: 1 })).toBe(22);
  });

  it("scrolls down so a row below the rows shown is the last one, whole", () => {
    expect(rowRevealScrollTop({ index: 30, rowSize: 22, scrollTop: 0, rowsShown: 400 })).toBe(
      31 * 22 - 400,
    );
  });

  it("leaves a row shown whole where it is", () => {
    expect(rowRevealScrollTop({ ...end, index: 25 })).toBeNull();
    expect(rowRevealScrollTop({ ...end, index: 22 })).toBeNull();
  });

  it("shows a row cut by an edge whole, by as little as it can", () => {
    // Row 21 starts at 462, 18px above the view's top at 480.
    expect(rowRevealScrollTop({ ...end, index: 21 })).toBe(462);
    // Row 18 ends at 418, 18px below a view of 400 from 0.
    expect(rowRevealScrollTop({ index: 18, rowSize: 22, scrollTop: 0, rowsShown: 400 })).toBe(18);
  });

  it("scales with the zoom: the row's height as laid out", () => {
    // At 150%, a 22px row is 33px: row 2 starts at 66.
    expect(rowRevealScrollTop({ index: 2, rowSize: 33, scrollTop: 900, rowsShown: 400 })).toBe(66);
  });

  it("does nothing for a row not on the sheet or before a row is measured", () => {
    expect(rowRevealScrollTop({ ...end, index: -1 })).toBeNull();
    expect(rowRevealScrollTop({ ...end, index: 1, rowSize: 0 })).toBeNull();
  });

  it("puts the row's top at the top when the view is shorter than a row", () => {
    expect(rowRevealScrollTop({ index: 10, rowSize: 22, scrollTop: 0, rowsShown: 10 })).toBe(220);
  });
});

describe("rowWhollyHidden", () => {
  const shown = { top: 100, bottom: 500 };
  it("is true only when no part of the row is among the rows shown", () => {
    expect(rowWhollyHidden({ top: 60, bottom: 100 }, shown)).toBe(true);
    expect(rowWhollyHidden({ top: 500, bottom: 522 }, shown)).toBe(true);
    expect(rowWhollyHidden({ top: 90, bottom: 112 }, shown)).toBe(false);
    expect(rowWhollyHidden({ top: 490, bottom: 512 }, shown)).toBe(false);
    expect(rowWhollyHidden({ top: 200, bottom: 222 }, shown)).toBe(false);
  });
});

/** A follower on a sheet showing the rows in `shown`, recording each row it scrolls to. */
function follower(shown: (row: number) => boolean) {
  const revealed: string[] = [];
  const onSelection = sheetSelectionFollower({
    hidden: (rowId) => !shown(Number(rowId)),
    reveal: (rowId) => {
      revealed.push(rowId);
    },
  });
  return { onSelection, revealed };
}

describe("sheetSelectionFollower", () => {
  // The view at the end of 40 rows: rows 22 to 39 shown, the rest not drawn or out of view.
  const atEnd = (row: number) => row >= 22;

  it("follows an arrow key to a row out of view (case 3: name 2, scroll to the end, ArrowDown)", () => {
    const { onSelection, revealed } = follower(atEnd);
    onSelection(cell(2), { end: cell(2) });
    revealed.length = 0;
    onSelection(cell(3), { end: cell(3) });
    expect(revealed).toEqual(["3"]);
  });

  it("follows Shift and an arrow to the range's end, not to the active cell", () => {
    const { onSelection, revealed } = follower((row) => row <= 18);
    onSelection(cell(2), { end: cell(2) });
    for (let end = 3; end <= 20; end += 1) onSelection(cell(2), { end: cell(end) });
    expect(revealed).toEqual(["19", "20"]);
  });

  it("does not move the view for a press, whose row is in view", () => {
    const { onSelection, revealed } = follower(atEnd);
    onSelection(cell(30), { end: cell(30) });
    onSelection(cell(39, "level:2"), { end: cell(39, "level:2") });
    expect(revealed).toEqual([]);
  });

  it("does not move the view for a Shift-press far from the active cell (case 1's selection)", () => {
    const shown = { rows: (row: number) => row <= 18 };
    const { onSelection, revealed } = follower((row) => shown.rows(row));
    onSelection(cell(2), { end: cell(2) });
    // The sheet scrolled to the end, then Shift-press on name 39: the active cell stays on row 2.
    shown.rows = atEnd;
    onSelection(cell(2), { end: cell(39) });
    expect(revealed).toEqual([]);
  });

  it("does not follow a Command-press either: the cell pressed becomes active, in view", () => {
    const shown = { rows: (row: number) => row <= 18 };
    const { onSelection, revealed } = follower((row) => shown.rows(row));
    onSelection(cell(2), { end: cell(2) });
    shown.rows = atEnd;
    onSelection(cell(39), { end: cell(39) });
    expect(revealed).toEqual([]);
  });

  it("follows the end of a drag that ended out of view, and nothing when cleared", () => {
    const { onSelection, revealed } = follower((row) => row <= 18);
    onSelection(cell(5), { end: cell(5) });
    onSelection(cell(5), { end: cell(25), dragged: true });
    onSelection(undefined);
    expect(revealed).toEqual(["25"]);
  });

  it("follows again after the selection was cleared", () => {
    const { onSelection, revealed } = follower(atEnd);
    onSelection(cell(3), { end: cell(3) });
    onSelection(undefined);
    onSelection(cell(3), { end: cell(3) });
    expect(revealed).toEqual(["3", "3"]);
  });
});
