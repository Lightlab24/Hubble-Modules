// keepSpreadsheetRoom: the least height a page gives its sheet's area in a short window, measured
// from the grid's own lengths. The grid, its rows and the area are stand-ins with the lengths a
// browser reports (offsetTop and offsetHeight are the grid's own lengths under its zoom).
import { afterEach, expect, it } from "vitest";
import { keepSpreadsheetRoom } from "../src/spreadsheet-controls.js";

interface FakeRow {
  offsetTop: number;
  offsetHeight: number;
  cells: { getAttribute(name: string): string | null }[];
  nodeType: 1;
  nodeName: "TR";
  parentElement: null;
  closest(selector: string): null;
}

const cell = (hidden = false) => ({
  getAttribute: (name: string) =>
    name === "aria-hidden" && hidden ? "true" : null,
});

/** A grid with headings `head` px tall and rows of the given heights (a filler's cells are all aria-hidden). */
function grid(head: number, rows: { height: number; filler?: boolean }[]) {
  let top = head;
  const body: FakeRow[] = rows.map(({ height, filler }) => {
    const row: FakeRow = {
      offsetTop: top,
      offsetHeight: height,
      cells: filler ? [cell(true), cell(true)] : [cell(), cell(true)],
      nodeType: 1,
      nodeName: "TR",
      parentElement: null,
      closest: () => null,
    };
    top += height;
    return row;
  });
  /** What the grid holds, for `contains`. */
  const inside = new Set<unknown>(body);
  const table = {
    isConnected: true,
    offsetHeight: top,
    tHead: { offsetTop: 0, offsetHeight: head },
    tBodies: [{ rows: body }],
    contains: (node: unknown) => inside.has(node),
  };
  return { table, body, inside };
}

function area() {
  const values = new Map<string, string>();
  return {
    values,
    style: {
      getPropertyValue: (name: string) => values.get(name) ?? "",
      setProperty: (name: string, value: string) => void values.set(name, value),
    },
  };
}

const keep = (
  table: ReturnType<typeof grid>["table"],
  box: ReturnType<typeof area>,
  rows?: number,
) =>
  keepSpreadsheetRoom({
    root: table as unknown as HTMLTableElement,
    area: box as unknown as HTMLElement,
    property: "--work-area-room",
    ...(rows === undefined ? {} : { rows }),
  });

const real = globalThis.MutationObserver;
afterEach(() => {
  globalThis.MutationObserver = real;
});

it("keeps the headings and two rows, at the zoom the grid is laid out at", () => {
  const { table } = grid(78, [{ height: 38 }, { height: 38 }, { height: 38 }]);
  const box = area();
  const room = keep(table, box);
  expect(box.values.get("--work-area-room")).toBe("154px");
  room.zoom(1.5);
  expect(box.values.get("--work-area-room")).toBe("231px");
  room.zoom(0.67);
  expect(box.values.get("--work-area-room")).toBe("103.18px");
});

it("passes over a filler row but keeps its height, and counts a band as a row", () => {
  const { table } = grid(152, [
    { height: 25, filler: true },
    { height: 25 },
    { height: 38 },
    { height: 38 },
  ]);
  const box = area();
  keep(table, box);
  expect(box.values.get("--work-area-room")).toBe("240px");
});

it("counts a row the grid does not have as a row's height", () => {
  const { table } = grid(76, [{ height: 38 }]);
  const box = area();
  keep(table, box);
  expect(box.values.get("--work-area-room")).toBe("152px");
  const three = area();
  keep(grid(76, [{ height: 38 }]).table, three, 3);
  expect(three.values.get("--work-area-room")).toBe("190px");
});

it("writes nothing while the grid is not drawn, so grids sharing an area leave it to the one drawn", () => {
  const shown = grid(78, [{ height: 38 }, { height: 38 }]);
  const hidden = grid(154, [{ height: 40 }, { height: 38 }]);
  hidden.table.offsetHeight = 0;
  const box = area();
  const first = keep(shown.table, box);
  const second = keep(hidden.table, box);
  second.zoom(2);
  expect(box.values.get("--work-area-room")).toBe("154px");
  // The second grid is shown in place of the first.
  hidden.table.offsetHeight = 232;
  shown.table.offsetHeight = 0;
  first.refresh();
  second.refresh();
  expect(box.values.get("--work-area-room")).toBe("464px");
  first.zoom(3);
  expect(box.values.get("--work-area-room")).toBe("464px");
});

it("measures again on a change to the rows, the headings or what is hidden, not on what a cell says or its selection", () => {
  let heard: ((records: unknown[]) => void) | undefined;
  globalThis.MutationObserver = class {
    constructor(callback: (records: unknown[]) => void) {
      heard = callback;
    }
    observe() {}
    disconnect() {}
  } as unknown as typeof MutationObserver;
  const { table, body, inside } = grid(78, [{ height: 38 }, { height: 38 }]);
  const box = area();
  const room = keep(table, box);
  expect(box.values.get("--work-area-room")).toBe("154px");
  /** An element in the grid, in the cell `inCell` (itself when that is its own name). */
  const element = (nodeName: string, inCell: "TD" | "TH") => {
    const made = {
      nodeType: 1,
      nodeName,
      parentElement: null,
      closest: (selector: string) =>
        selector === "td, th" ? (nodeName === inCell ? made : { nodeName: inCell }) : null,
    };
    return made;
  };
  const td = element("TD", "TD");
  const slider = element("DIV", "TD");
  const div = element("DIV", "TH");
  inside.add(td).add(slider).add(div);
  // The headings grow (a lane header's content arrives a frame later).
  table.tHead.offsetHeight = 80;
  for (const row of body) row.offsetTop += 2;
  heard!([{ type: "childList", target: td }]);
  heard!([{ type: "attributes", attributeName: "data-hubble-spreadsheet-selected", target: td }]);
  heard!([{ type: "attributes", attributeName: "style", target: slider }]);
  heard!([{ type: "childList", target: slider }]);
  expect(box.values.get("--work-area-room")).toBe("154px");
  heard!([{ type: "childList", target: div }]);
  expect(box.values.get("--work-area-room")).toBe("156px");
  // Hidden or shown anywhere in the area, inside the grid or not.
  table.offsetHeight = 0;
  heard!([{ type: "attributes", attributeName: "hidden", target: {} }]);
  room.zoom(2);
  expect(box.values.get("--work-area-room")).toBe("156px");
  room.dispose();
});
