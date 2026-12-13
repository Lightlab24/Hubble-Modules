// keepSpreadsheetRoom: the least height a page gives its sheet's area in a short window, measured
// from the grid's own lengths and the box it scrolls in. The grid, its rows, the box and the area
// are stand-ins with the lengths a browser reports (offsetTop and offsetHeight are the grid's own
// lengths under its zoom; getBoundingClientRect is drawn, its zoom, a transform and a scroll
// included).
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

const real = {
  MutationObserver: globalThis.MutationObserver,
  ResizeObserver: globalThis.ResizeObserver,
  requestAnimationFrame: globalThis.requestAnimationFrame,
  cancelAnimationFrame: globalThis.cancelAnimationFrame,
  getComputedStyle: globalThis.getComputedStyle,
};
afterEach(() => {
  Object.assign(globalThis, real);
});

/**
 * A grid in the box it scrolls in, as Ping's is: the box holds `padding` above the grid, the grid
 * has its own `margin` on top, laid out at `zoom`, and the box is `height` tall with `bar` px of
 * it taken by a scrollbar along its bottom. `picture` is a pinch's scale on the box, and `scroll`
 * how far it is scrolled down: neither moves the grid in the box's layout.
 */
function boxed(
  made: ReturnType<typeof grid>,
  {
    padding = 0,
    margin = 0,
    zoom = 1,
    height = 300,
    bar = 0,
    picture = 1,
    scroll = 0,
  }: {
    padding?: number;
    margin?: number;
    zoom?: number;
    height?: number;
    bar?: number;
    picture?: number;
    scroll?: number;
  } = {},
) {
  const box = {
    offsetHeight: height,
    clientHeight: height - bar,
    offsetWidth: 400,
    clientTop: 0,
    scrollTop: scroll,
    layout: { padding, margin, zoom, picture },
    // Drawn at its layout height, which offsetHeight rounds to a whole number.
    getBoundingClientRect: () => ({ top: 100, height: (box.offsetHeight - 0.47) * box.layout.picture }),
    /** Hubble's chrome over the grid in the box: its layer (`.hubble-spreadsheet-chrome`). */
    chrome: {
      nodeType: 1,
      nodeName: "DIV",
      closest: (selector: string): unknown =>
        selector === ".hubble-spreadsheet-chrome" ? box.chrome : null,
    },
    /** A notice of the page's above the grid, inside the box. */
    notice: { nodeType: 1, nodeName: "DIV", closest: (): unknown => null },
    contains: (node: unknown) =>
      node === box.chrome || node === box.notice || node === table || made.inside.has(node),
  };
  const table = Object.assign(made.table, {
    offsetWidth: 600,
    closest: (selector: string) =>
      selector === "[data-hubble-sheet-scroll]" ? box : null,
    getBoundingClientRect: () => ({
      top:
        100 +
        (box.layout.padding + box.layout.margin * box.layout.zoom - box.scrollTop) *
          box.layout.picture,
    }),
  });
  globalThis.getComputedStyle = ((element: unknown) =>
    element === table
      ? {
          marginTop: `${String(box.layout.margin)}px`,
          zoom: String(box.layout.zoom),
          getPropertyValue: () => "38px",
        }
      : element === box
        ? {
            transform:
              box.layout.picture === 1
                ? "none"
                : `matrix(${String(box.layout.picture)}, 0, 0, ${String(box.layout.picture)}, 12, 30)`,
            getPropertyValue: () => "",
          }
        : { getPropertyValue: () => "" }) as unknown as typeof getComputedStyle;
  return { box, table };
}

/** An area that holds the box. */
function areaWithBox() {
  return Object.assign(area(), { contains: () => true });
}

const keepIn = (table: unknown, holder: ReturnType<typeof area>) =>
  keepSpreadsheetRoom({
    root: table as HTMLTableElement,
    area: holder as unknown as HTMLElement,
    property: "--work-area-room",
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

it("measures from the top of what the box scrolls: its padding and the grid's margin count, a pinch's picture and a scroll do not", () => {
  // Ping: the grid's 8px margin in a box with no padding. Headings 76px and two 38px rows end at 152px.
  const ping = boxed(grid(76, [{ height: 38 }, { height: 38 }, { height: 38 }]), { margin: 8 });
  const box = areaWithBox();
  const room = keepIn(ping.table, box);
  expect(box.values.get("--work-area-room")).toBe("160px");
  // The margin is the grid's own, so its zoom scales it: 8 + 152 at 150%.
  room.zoom(1.5);
  expect(box.values.get("--work-area-room")).toBe("240px");
  // Measured again while the grid is laid out at 150%, scrolled 30px down, then in a pinch's
  // picture at twice that: the same (the box's drawn height over its offsetHeight, a whole
  // number, gave a room that changed with the scroll).
  ping.box.layout.zoom = 1.5;
  ping.box.scrollTop = 30;
  room.refresh();
  expect(box.values.get("--work-area-room")).toBe("240px");
  ping.box.layout.picture = 2;
  room.refresh();
  expect(box.values.get("--work-area-room")).toBe("240px");
  // Padding of the box's own is not the grid's, so the zoom leaves it as it is: 6 + (8 + 152) x 1.5.
  const padded = boxed(grid(76, [{ height: 38 }, { height: 38 }]), { padding: 6, margin: 8, zoom: 1.5 });
  const other = areaWithBox();
  keepIn(padded.table, other).zoom(1.5);
  expect(other.values.get("--work-area-room")).toBe("246px");
});

it("adds a scrollbar along the box's bottom that takes room, reads it again at a new zoom, and keeps it until a width changes", () => {
  const made = boxed(grid(78, [{ height: 38 }, { height: 38 }, { height: 38 }]), { height: 154, bar: 11 });
  const box = areaWithBox();
  const room = keepIn(made.table, box);
  // A Mac with a mouse: the box's 11px scrollbar is under the rows, so the room holds it too.
  expect(box.values.get("--work-area-room")).toBe("165px");
  // At 50% the grid fits the box's width and no scrollbar runs along its bottom.
  made.box.clientHeight = made.box.offsetHeight;
  room.zoom(0.5);
  expect(box.values.get("--work-area-room")).toBe("77px");
  // Back at 100% it is there again.
  made.box.clientHeight = made.box.offsetHeight - 11;
  room.zoom(1);
  expect(box.values.get("--work-area-room")).toBe("165px");
  // The room it gave lets the box drop the scrollbar it needed sideways (its rows fit, so its
  // scrollbar down goes and the grid fits its width). Nothing it measures changed width: the
  // scrollbar's room stays, or the box would shrink, need it again and never settle.
  made.box.clientHeight = made.box.offsetHeight;
  room.refresh();
  expect(box.values.get("--work-area-room")).toBe("165px");
  // A wider box is a new reading.
  made.box.offsetWidth = 900;
  room.refresh();
  expect(box.values.get("--work-area-room")).toBe("154px");
  // Edges of the box count as well: 1px above and below.
  made.box.offsetHeight = 156;
  made.box.clientHeight = 154;
  made.box.offsetWidth = 901;
  room.refresh();
  expect(box.values.get("--work-area-room")).toBe("156px");
});

it("hears a scrollbar that comes with a change to the box's size in a resize observer that only reads, and writes the room in the next frame", () => {
  let heard: (() => void) | undefined;
  const observed: unknown[] = [];
  globalThis.ResizeObserver = class {
    constructor(callback: () => void) {
      heard = callback;
    }
    observe(target: unknown, options?: ResizeObserverOptions) {
      observed.push([target, options?.box]);
    }
    disconnect() {
      heard = undefined;
    }
  } as unknown as typeof ResizeObserver;
  const frames = new Map<number, () => void>();
  let next = 0;
  globalThis.requestAnimationFrame = ((callback: () => void) => {
    frames.set(++next, callback);
    return next;
  }) as unknown as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = ((id: number) => {
    frames.delete(id);
  }) as unknown as typeof cancelAnimationFrame;
  const made = boxed(grid(78, [{ height: 38 }, { height: 38 }, { height: 38 }]), { height: 154 });
  const box = areaWithBox();
  const room = keepIn(made.table, box);
  // Its border box: its content box would hear a scrollbar come and go while Hubble's observers run.
  expect(observed).toEqual([[made.box, "border-box"]]);
  expect(box.values.get("--work-area-room")).toBe("154px");
  // Its own write, or anything else that leaves the widths and the scrollbar as they were: nothing.
  heard!();
  expect(frames.size).toBe(0);
  // The window narrows and a scrollbar comes along the box's bottom: the observer only reads.
  made.box.offsetWidth = 390;
  made.box.clientHeight = 143;
  heard!();
  heard!();
  expect(box.values.get("--work-area-room")).toBe("154px");
  expect(frames.size).toBe(1);
  // The next frame, before it is drawn, has the room.
  for (const [id, frame] of frames) {
    frames.delete(id);
    frame();
  }
  expect(box.values.get("--work-area-room")).toBe("165px");
  // A change of width waiting for its frame is dropped with the room.
  made.box.offsetWidth = 380;
  heard!();
  expect(frames.size).toBe(1);
  room.dispose();
  expect(frames.size).toBe(0);
  expect(heard).toBeUndefined();
});

it("does not measure for Hubble's chrome over the grid shown or hidden in its box, which happens while the box's observers run", () => {
  let heard: ((records: unknown[]) => void) | undefined;
  globalThis.MutationObserver = class {
    constructor(callback: (records: unknown[]) => void) {
      heard = callback;
    }
    observe() {}
    disconnect() {}
  } as unknown as typeof MutationObserver;
  const rows = grid(78, [{ height: 38 }, { height: 38 }]);
  const made = boxed(rows);
  const box = areaWithBox();
  keepIn(made.table, box);
  expect(box.values.get("--work-area-room")).toBe("154px");
  made.table.tHead.offsetHeight = 80;
  for (const row of rows.body) row.offsetTop += 2;
  // The fill handle or a cell's list button, hidden or shown: nothing measured.
  heard!([{ type: "attributes", attributeName: "hidden", target: made.box.chrome }]);
  expect(box.values.get("--work-area-room")).toBe("154px");
  // The box itself, or anything else in the area: measured.
  heard!([{ type: "attributes", attributeName: "hidden", target: made.box }]);
  expect(box.values.get("--work-area-room")).toBe("156px");
});

it("hears a notice of the page's above the grid in the box shown or hidden, with no refresh", () => {
  let heard: ((records: unknown[]) => void) | undefined;
  globalThis.MutationObserver = class {
    constructor(callback: (records: unknown[]) => void) {
      heard = callback;
    }
    observe() {}
    disconnect() {}
  } as unknown as typeof MutationObserver;
  // The box holds a 40px notice above the grid: 40 + 78 + 2 x 38.
  const made = boxed(grid(78, [{ height: 38 }, { height: 38 }]), { padding: 40 });
  const box = areaWithBox();
  keepIn(made.table, box);
  expect(box.values.get("--work-area-room")).toBe("194px");
  // The page hides it: the room is 40px less, before the next frame.
  made.box.layout.padding = 0;
  heard!([{ type: "attributes", attributeName: "hidden", target: made.box.notice }]);
  expect(box.values.get("--work-area-room")).toBe("154px");
  // And shows it again.
  made.box.layout.padding = 40;
  heard!([{ type: "attributes", attributeName: "hidden", target: made.box.notice }]);
  expect(box.values.get("--work-area-room")).toBe("194px");
  // Hubble's own chrome over the grid, hidden or shown in the same box, is still passed over.
  made.box.layout.padding = 0;
  heard!([{ type: "attributes", attributeName: "hidden", target: made.box.chrome }]);
  expect(box.values.get("--work-area-room")).toBe("194px");
});

it("measures in the window's own resize, so the first frame drawn at the new size has the room", () => {
  const listeners = new Map<string, () => void>();
  const frames = new Map<number, () => void>();
  let next = 0;
  globalThis.requestAnimationFrame = ((callback: () => void) => {
    frames.set(++next, callback);
    return next;
  }) as unknown as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = ((id: number) => {
    frames.delete(id);
  }) as unknown as typeof cancelAnimationFrame;
  let observed: (() => void) | undefined;
  globalThis.ResizeObserver = class {
    constructor(callback: () => void) {
      observed = callback;
    }
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  const made = boxed(grid(78, [{ height: 38 }, { height: 38 }, { height: 38 }]), { height: 154 });
  const box = Object.assign(areaWithBox(), {
    ownerDocument: {
      defaultView: {
        addEventListener: (type: string, listener: () => void) => void listeners.set(type, listener),
        removeEventListener: (type: string, listener: () => void) => {
          if (listeners.get(type) === listener) listeners.delete(type);
        },
      },
    },
  });
  const room = keepIn(made.table, box);
  expect(box.values.get("--work-area-room")).toBe("154px");
  // The window narrows and a scrollbar comes along the box's bottom: its resize, which comes
  // before the frame's animation callbacks and resize observers, writes the room at once.
  made.box.offsetWidth = 390;
  made.box.clientHeight = 143;
  listeners.get("resize")?.();
  expect(box.values.get("--work-area-room")).toBe("165px");
  // The box's resize observer then has nothing left to do.
  observed?.();
  expect(frames.size).toBe(0);
  room.dispose();
  expect(listeners.has("resize")).toBe(false);
});
