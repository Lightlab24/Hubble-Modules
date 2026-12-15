import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { SpreadsheetControls } from "@hubble/module-sdk/spreadsheet-controls";

import { LevelsPanel } from "../src/frontend/LevelsPanel.js";
import {
  matrixSelectionFollower,
  matrixTakesPress,
  pressedDestinations,
} from "../src/frontend/matrix-kit.js";
import { MatrixEmpty } from "../src/frontend/MatrixView.js";
import { NamesNoMatch } from "../src/frontend/NamesView.js";
import {
  crosspointReadout,
  levelsSummary,
  matrixAddressOf,
  matrixColumnId,
  matrixColumnsMatching,
  matrixDragPress,
  matrixMark,
  matrixPress,
  matrixRangePress,
  matrixRowId,
  matrixRowsMatching,
  matrixShownLevels,
  keptMatrixWindow,
  matrixWindow,
  replacedRouteWords,
  toggleLevel,
  soloLevel,
  paintLevels,
  type MatrixFailure,
  type MatrixLevel,
} from "../src/frontend/matrix-model.js";
import {
  routeCellKey,
  type RouteCellOverlay,
} from "../src/frontend/routes-sheet-model.js";

const LEVELS: readonly MatrixLevel[] = Array.from({ length: 17 }, (_, i) => ({
  level: i + 1,
  name: i === 0 ? "Video" : `Audio ${String(i)}`,
}));
const ALL = LEVELS.map(({ level }) => level);

function table(
  rows: Record<number, number | readonly number[]>,
): ReadonlyMap<number, ReadonlyMap<number, number>> {
  return new Map(
    Object.entries(rows).map(([destination, feed]) => [
      Number(destination),
      new Map(
        ALL.map((level) => [
          level,
          typeof feed === "number" ? feed : (feed[level - 1] ?? 0),
        ]),
      ),
    ]),
  );
}

// VTR MON (4): PGM (7) on video, VTR A (13) on audio. CLIENT 1 (5): PGM on every level.
const routes = table({
  1: 1,
  4: [7, ...Array.from({ length: 16 }, () => 13)],
  5: 7,
});
const none = new Map<string, never>();

function staged(
  destination: number,
  source: number,
  levels: readonly number[] = ALL,
  phase: RouteCellOverlay["phase"] = "staged",
): Map<string, RouteCellOverlay> {
  return new Map(
    levels.map((level) => [routeCellKey(destination, level), { source, phase }]),
  );
}

describe("matrixMark", () => {
  const mark = (
    destination: number,
    source: number,
    extra: {
      levels?: readonly number[];
      staged?: ReadonlyMap<string, RouteCellOverlay>;
      failed?: ReadonlyMap<string, MatrixFailure>;
    } = {},
  ) =>
    matrixMark({
      destination,
      source,
      levels: extra.levels ?? ALL,
      routes,
      staged: extra.staged ?? none,
      failed: extra.failed ?? none,
    });

  it("is full on every ticked level and half on some", () => {
    expect(mark(5, 7)).toBe("full");
    expect(mark(4, 7)).toBe("half");
    expect(mark(4, 13)).toBe("half");
    expect(mark(4, 7, { levels: [1] })).toBe("full");
    expect(mark(4, 13, { levels: [1] })).toBeNull();
    expect(mark(5, 3)).toBeNull();
  });

  it("is yellow where staged and rings the source it will leave", () => {
    const held = staged(5, 3);
    expect(mark(5, 3, { staged: held })).toBe("staged");
    expect(mark(5, 7, { staged: held })).toBe("ring");
  });

  it("rings only on ticked levels the staged route replaces", () => {
    const audioOnly = staged(5, 3, [2, 3]);
    expect(mark(5, 7, { staged: audioOnly, levels: [1] })).toBe("full");
    expect(mark(5, 7, { staged: audioOnly })).toBe("ring");
    expect(mark(5, 3, { staged: audioOnly, levels: [1] })).toBeNull();
  });

  it("says sending once a staged route is on its way", () => {
    expect(mark(5, 3, { staged: staged(5, 3, ALL, "sending") })).toBe(
      "sending",
    );
  });

  it("is red where the router refused it, and keeps the ring", () => {
    const failed = new Map(
      ALL.map((level) => [
        routeCellKey(5, level),
        { source: 3, reason: "connection unavailable" },
      ]),
    );
    expect(mark(5, 3, { failed })).toBe("failed");
    expect(mark(5, 7, { failed })).toBe("ring");
  });

  it("draws nothing with no level ticked", () => {
    expect(mark(5, 7, { levels: [] })).toBeNull();
  });

  it("shows a salvo against what is on air", () => {
    const salvo = table({ 1: 3, 5: 7 });
    const onAir = routes;
    const salvoMark = (destination: number, source: number) =>
      matrixMark({
        destination,
        source,
        levels: ALL,
        routes: salvo,
        onAir,
        staged: none,
        failed: none,
      });
    expect(salvoMark(1, 3)).toBe("full");
    // CAM 1 is on air at DIR MON 1 and Recall replaces it.
    expect(salvoMark(1, 1)).toBe("ring");
    // The salvo holds what is already on air: no ring.
    expect(salvoMark(5, 7)).toBe("full");
    // Not in the salvo: Recall leaves VTR MON alone.
    expect(salvoMark(4, 7)).toBeNull();
  });
});

describe("matrixPress", () => {
  const press = (
    destination: number,
    source: number,
    extra: {
      levels?: readonly number[];
      staged?: ReadonlyMap<string, RouteCellOverlay>;
      failed?: ReadonlyMap<string, MatrixFailure>;
    } = {},
  ) =>
    matrixPress({
      destination,
      source,
      levels: extra.levels ?? ALL,
      routes,
      staged: extra.staged ?? none,
      failed: extra.failed ?? none,
    });

  it("stages the source on the ticked levels", () => {
    const result = press(5, 3, { levels: [1, 2, 3] });
    expect(result.action).toBe("stage");
    expect(result.changes).toEqual([
      { destination: 5, levels: [1, 2, 3], source: 3 },
    ]);
  });

  it("leaves out levels already on that source", () => {
    const result = press(4, 7);
    expect(result.levels).toEqual(ALL.slice(1));
  });

  it("changes nothing when the source is on every ticked level", () => {
    expect(press(5, 7).action).toBe("none");
    expect(press(5, 7).changes).toEqual([]);
  });

  it("takes back a staged mark on a second press", () => {
    const result = press(5, 3, { staged: staged(5, 3, [1, 2]) });
    expect(result.action).toBe("unstage");
    expect(result.changes).toEqual([
      { destination: 5, levels: [1, 2], source: null },
    ]);
  });

  it("takes back a failed mark", () => {
    const failed = new Map([
      [routeCellKey(5, 1), { source: 3, reason: "refused" }],
    ]);
    expect(press(5, 3, { failed }).action).toBe("unstage");
  });

  it("restages a level staged elsewhere back to what is on air", () => {
    // CAM 3 is staged to CLIENT 1; a press on PGM, on air there, puts PGM back.
    const result = press(5, 7, { staged: staged(5, 3) });
    expect(result.action).toBe("stage");
    expect(result.levels).toEqual(ALL);
  });

  it("says which staged routes from another source a press would replace, by level", () => {
    // CAM 3 staged on levels 1-2 and CAM 4 on level 3 of CLIENT 1; PGM pressed on levels 2-4.
    const both = new Map([...staged(5, 3, [1, 2]), ...staged(5, 4, [3])]);
    const result = press(5, 9, { levels: [2, 3, 4], staged: both });
    expect(result.action).toBe("stage");
    expect(result.replaces).toEqual([
      { destination: 5, source: 3, levels: [2] },
      { destination: 5, source: 4, levels: [3] },
    ]);
    // A press on the staged crosspoint itself takes it back, and replaces nothing.
    expect(press(5, 3, { staged: both }).replaces).toEqual([]);
    // Nothing staged, or staged from this source: nothing to replace.
    expect(press(5, 3).replaces).toEqual([]);
    // A route on its way is not asked about: the page can't change it while it is sent.
    expect(
      press(5, 9, { staged: staged(5, 3, ALL, "sending") }).replaces,
    ).toEqual([]);
  });
});

describe("matrixDragPress (a crosspoint a drag crossed)", () => {
  const cross = (
    destination: number,
    source: number,
    extra: {
      levels?: readonly number[];
      staged?: ReadonlyMap<string, RouteCellOverlay>;
    } = {},
  ) =>
    matrixDragPress({
      destination,
      source,
      levels: extra.levels ?? ALL,
      routes,
      staged: extra.staged ?? none,
      failed: none,
    });

  it("stages the source as a press does", () => {
    expect(cross(5, 3, { levels: [1, 2] })).toMatchObject({
      action: "stage",
      changes: [{ destination: 5, levels: [1, 2], source: 3 }],
    });
  });

  it("takes nothing back: a crosspoint this source is staged on is left as it is", () => {
    expect(cross(5, 3, { staged: staged(5, 3) })).toMatchObject({
      action: "none",
      changes: [],
    });
  });

  it("leaves a source already routed alone", () => {
    expect(cross(5, 7).action).toBe("none");
  });

  it("replaces a route staged from another source, on every ticked level", () => {
    expect(cross(5, 3, { staged: staged(5, 9, [1, 2]) })).toMatchObject({
      action: "stage",
      changes: [{ destination: 5, levels: ALL, source: 3 }],
    });
  });
});

describe("matrixRangePress", () => {
  const range = (
    destinations: readonly number[],
    source: number,
    extra: { staged?: ReadonlyMap<string, RouteCellOverlay>; levels?: readonly number[] } = {},
  ) =>
    matrixRangePress({
      destinations,
      pressed: destinations.at(-1) ?? 0,
      source,
      levels: extra.levels ?? ALL,
      routes,
      staged: extra.staged ?? none,
      failed: none,
    });

  it("stages one source on every selected destination, one change each", () => {
    const result = range([1, 2, 3], 9, { levels: [1, 2] });
    expect(result.action).toBe("stage");
    expect(result.destination).toBe(3);
    expect(result.changes).toEqual([
      { destination: 1, levels: [1, 2], source: 9 },
      { destination: 2, levels: [1, 2], source: 9 },
      { destination: 3, levels: [1, 2], source: 9 },
    ]);
    expect(result.replaces).toEqual([]);
  });

  it("leaves a destination already on the source, staged from it, or staged from another", () => {
    // 5 is on PGM (7) already; 2 is staged from PGM; 3 is staged from CAM 3.
    const held = new Map([...staged(2, 7), ...staged(3, 3)]);
    const result = range([2, 3, 5, 6], 7, { staged: held });
    expect(result.changes).toEqual([{ destination: 6, levels: ALL, source: 7 }]);
    expect(range([5], 7).action).toBe("none");
  });
});

describe("View routes", () => {
  it("follows the ticked levels, or shows every level or one", () => {
    expect(matrixShownLevels("ticked", [2, 3], LEVELS)).toEqual([2, 3]);
    expect(matrixShownLevels("all", [2, 3], LEVELS)).toEqual(ALL);
    expect(matrixShownLevels(1, [2, 3], LEVELS)).toEqual([1]);
    // A level the router no longer has reads as following the ticks.
    expect(matrixShownLevels(40, [2, 3], LEVELS)).toEqual([2, 3]);
  });

  it("marks routes on the levels shown, and staged routes on the ticked ones too", () => {
    // VTR MON: PGM on video, VTR A on audio. Shown: video only; ticked: audio 1.
    const mark = (source: number, stagedHere = none as ReadonlyMap<string, RouteCellOverlay>) =>
      matrixMark({
        destination: 4,
        source,
        levels: [1],
        stagedLevels: [1, 2],
        routes,
        staged: stagedHere,
        failed: none,
      });
    expect(mark(7)).toBe("full");
    expect(mark(13)).toBeNull();
    expect(mark(9, staged(4, 9, [2]))).toBe("staged");
  });
});

describe("Replace the staged route?", () => {
  const name = (address: number) => ({ 3: "CAM 3", 4: "CAM 4", 9: "PGM" })[address] ?? "?";
  it("says what becomes what, and on which levels where there are several", () => {
    expect(
      replacedRouteWords({
        replaces: [{ destination: 5, source: 3, levels: [1] }],
        source: 9,
        sourceName: name,
        levels: [],
      }),
    ).toBe("CAM 3 becomes PGM.");
    expect(
      replacedRouteWords({
        replaces: [
          { destination: 5, source: 3, levels: [1, 2] },
          { destination: 5, source: 4, levels: [3] },
        ],
        source: 9,
        sourceName: name,
        levels: LEVELS,
      }),
    ).toBe("CAM 3 and CAM 4 become PGM on Video, Audio 1–2.");
    expect(
      replacedRouteWords({
        replaces: [{ destination: 5, source: 3, levels: ALL }],
        source: 9,
        sourceName: name,
        levels: LEVELS,
      }),
    ).toBe("CAM 3 becomes PGM on every level.");
  });
});

describe("words", () => {
  it("names the ticked levels, joining runs", () => {
    expect(levelsSummary(ALL, LEVELS)).toBe("All");
    expect(levelsSummary([], LEVELS)).toBe("None");
    expect(levelsSummary([1, 2, 3], LEVELS)).toBe("Video, Audio 1–2");
    expect(levelsSummary([2, 3, 5, 9], LEVELS)).toBe(
      "Audio 1–2, Audio 4, Audio 8",
    );
    expect(
      levelsSummary([1, 3], [
        { level: 1, name: "L1" },
        { level: 2, name: "L2" },
        { level: 3, name: "L3" },
      ]),
    ).toBe("L1, L3");
  });

  it("reads the crosspoint under the pointer", () => {
    const words = (mark: Parameters<typeof crosspointReadout>[0]["mark"]) =>
      crosspointReadout({
        destination: { address: 5, label: "CLIENT 1" },
        source: { address: 3, label: "CAM 3" },
        mark,
        subject: "routes",
      });
    expect(words("staged")).toBe("CAM 3 → CLIENT 1 · staged");
    expect(words("failed")).toBe("CAM 3 → CLIENT 1 · failed");
    expect(words(null)).toBe("CAM 3 → CLIENT 1");
    expect(
      crosspointReadout({
        destination: { address: 5, label: null },
        source: { address: 3, label: " " },
        mark: "ring",
        subject: "salvo",
      }),
    ).toBe("3 → 5 · on air, replaced on Recall");
  });

  it("keeps the router's order when a level is ticked", () => {
    expect(toggleLevel([3, 1], 2, true, LEVELS)).toEqual([1, 2, 3]);
    expect(toggleLevel([1, 2, 3], 2, false, LEVELS)).toEqual([1, 3]);
    // A Shift-press: that level alone; on the only level ticked, every level but it.
    const every = LEVELS.map(({ level }) => level);
    expect(soloLevel([1, 3], 2, LEVELS)).toEqual([2]);
    expect(soloLevel(every, 2, LEVELS)).toEqual([2]);
    expect(soloLevel([2], 2, LEVELS)).toEqual(every.filter((each) => each !== 2));
    // A drag: the levels passed take the first one's change; dragging back gives them back.
    expect(paintLevels([3], 1, 2, true, LEVELS)).toEqual([1, 2, 3]);
    expect(paintLevels([1, 2, 3], 3, 2, false, LEVELS)).toEqual([1]);
    expect(paintLevels([1, 2, 3], 3, 3, false, LEVELS)).toEqual([1, 2]);
  });
});

describe("rows, columns and the drawn window", () => {
  const destinations = [
    { address: 1, label: "DIR MON 1" },
    { address: 4, label: "VTR MON" },
    { address: 5, label: "CLIENT 1" },
  ];

  it("searches by number or name, and Fed only follows the armed source", () => {
    expect(
      matrixRowsMatching(destinations, {
        search: "client",
        fedBy: null,
        routes,
        levels: ALL,
      }).map(({ address }) => address),
    ).toEqual([5]);
    expect(
      matrixRowsMatching(destinations, {
        search: null,
        fedBy: 7,
        routes,
        levels: ALL,
      }).map(({ address }) => address),
    ).toEqual([4, 5]);
    // Fed on a level that isn't ticked doesn't count.
    expect(
      matrixRowsMatching(destinations, {
        search: null,
        fedBy: 7,
        routes,
        levels: [2],
      }).map(({ address }) => address),
    ).toEqual([5]);
    expect(matrixColumnsMatching(destinations, "4")).toEqual([
      { address: 4, label: "VTR MON" },
    ]);
  });

  it("draws what is in view and the overscan, at any zoom", () => {
    expect(
      matrixWindow({ offset: 0, extent: 300, size: 30, count: 160, overscan: 6 }),
    ).toEqual({ start: 0, end: 17 });
    expect(
      matrixWindow({
        offset: 3000,
        extent: 300,
        size: 30,
        count: 160,
        overscan: 6,
      }),
    ).toEqual({ start: 94, end: 117 });
    expect(
      matrixWindow({
        offset: 99_999,
        extent: 300,
        size: 30,
        count: 160,
        overscan: 6,
      }),
    ).toEqual({ start: 160, end: 160 });
    expect(
      matrixWindow({ offset: 0, extent: 300, size: 0, count: 160, overscan: 6 }),
    ).toEqual({ start: 0, end: 0 });
  });

  it("round-trips a cell's address", () => {
    expect(matrixAddressOf(matrixRowId(160), matrixColumnId(7))).toEqual({
      destination: 160,
      source: 7,
    });
    expect(matrixAddressOf("x1", "s1")).toBeNull();
  });
});

describe("keptMatrixWindow", () => {
  const drawn = { start: 10, end: 50 };
  it("keeps the window drawn while the new one differs by half the overscan or less", () => {
    expect(keptMatrixWindow(drawn, { start: 11, end: 49 }, 200, 6)).toBe(drawn);
    expect(keptMatrixWindow(drawn, { start: 13, end: 53 }, 200, 6)).toBe(drawn);
  });
  it("takes the new window once an end has moved further, or nothing was drawn", () => {
    const moved = { start: 14, end: 54 };
    expect(keptMatrixWindow(drawn, moved, 200, 6)).toBe(moved);
    expect(keptMatrixWindow(null, moved, 200, 6)).toBe(moved);
    expect(keptMatrixWindow({ start: 0, end: 0 }, moved, 200, 6)).toBe(moved);
  });
  it("draws the first and the last as soon as the window reaches them, and never past the count", () => {
    const first = { start: 0, end: 39 };
    expect(keptMatrixWindow({ start: 1, end: 40 }, first, 200, 6)).toBe(first);
    const last = { start: 161, end: 200 };
    expect(keptMatrixWindow({ start: 160, end: 199 }, last, 200, 6)).toBe(last);
    const fewer = { start: 10, end: 48 };
    expect(keptMatrixWindow(drawn, fewer, 48, 6)).toBe(fewer);
  });
});

describe("LevelsPanel", () => {
  const render = (levels: readonly MatrixLevel[], ticked: readonly number[]) =>
    renderToStaticMarkup(
      createElement(LevelsPanel, {
        levels,
        ticked,
        shown: "ticked",
        onShownChange: () => undefined,
        subject: "routes",
        enabled: true,
        onTickedChange: () => undefined,
      }),
    );

  it("is not drawn on a one-level router", () => {
    expect(render([{ level: 1, name: "Level 1" }], [1])).toBe("");
  });

  it("ticks each level by name and counts what is ticked", () => {
    const markup = render(LEVELS, [1, 2, 3]);
    // The panel's title, "Levels to change", is the kit's side panel's (matrix-kit.tsx).
    expect(markup).toContain("3 of 17");
    expect(markup.match(/data-hubble-check/gu)).toHaveLength(18);
    expect(markup).toContain("Audio 16");
    expect(markup).toContain("On air: some ticked levels");
    expect(render(LEVELS, ALL)).toContain(">17<");
  });

  it("has View routes, following Levels to change, then All levels and each level by name", () => {
    const markup = render(LEVELS, [1, 2, 3]);
    expect(markup).toContain("View routes");
    const options = [...markup.matchAll(/<option value="([^"]+)"[^>]*>([^<]+)</gu)].map(
      ([, value, words]) => `${value ?? ""}=${words ?? ""}`,
    );
    expect(options.slice(0, 3)).toEqual([
      "ticked=Levels to change",
      "all=All levels",
      "1=Video",
    ]);
    expect(options).toHaveLength(19);
    const apart = renderToStaticMarkup(
      createElement(LevelsPanel, {
        levels: LEVELS,
        ticked: [1],
        shown: "all",
        onShownChange: () => undefined,
        subject: "routes",
        enabled: true,
        onTickedChange: () => undefined,
      }),
    );
    expect(apart).toContain("On air: some levels shown");
    expect(apart).toContain("On air: every level shown");
  });
});

describe("pressedDestinations (the kit adapter)", () => {
  const controls = (rows: number[], columns: number[]) =>
    ({
      selection: () => ({
        active: { rowId: `d${String(rows[0])}`, columnId: `s${String(columns[0])}` },
        rows: rows.map((row) => `d${String(row)}`),
        cells: rows.flatMap((row) =>
          columns.map((column) => ({ rowId: `d${String(row)}`, columnId: `s${String(column)}` })),
        ),
      }),
    }) as unknown as SpreadsheetControls;

  it("is every selected row for a selection in the pressed source's column", () => {
    expect(pressedDestinations(controls([3, 4, 5], [9]), 3, 9)).toEqual([3, 4, 5]);
  });

  it("is the crosspoint alone for one cell, another column, two columns or a row outside", () => {
    expect(pressedDestinations(controls([3], [9]), 3, 9)).toBeNull();
    expect(pressedDestinations(controls([3, 4], [8]), 3, 9)).toBeNull();
    expect(pressedDestinations(controls([3, 4], [9, 10]), 3, 9)).toBeNull();
    expect(pressedDestinations(controls([3, 4], [9]), 7, 9)).toBeNull();
    expect(pressedDestinations(null, 3, 9)).toBeNull();
  });

  it("with the kit's range press, is every selected row in the pressed column", () => {
    expect(
      pressedDestinations(controls([3, 4], [8, 9]), 4, 9, { range: true }),
    ).toEqual([3, 4]);
  });
});

describe("matrixSelectionFollower (the Matrix's onSelection)", () => {
  const follower = () => {
    const revealed: string[] = [];
    const active: unknown[] = [];
    const pointed: unknown[] = [];
    const onSelection = matrixSelectionFollower({
      setActive: (next) => active.push(next),
      setPointed: (next) => pointed.push(next),
      reveal: (destination, source) =>
        revealed.push(`${String(destination)}/${String(source)}`),
    });
    return { onSelection, revealed, active, pointed };
  };

  it("scrolls to the active crosspoint when it moves, and not when Hubble tells the same one again", () => {
    const { onSelection, revealed, active } = follower();
    onSelection({ rowId: "d1", columnId: "s1" });
    expect(revealed).toEqual(["1/1"]);
    // A Shift-press 30 rows below, with d1/s1 scrolled out of view: Hubble tells the same active
    // crosspoint at pointer down, as it does for Shift and an arrow. The view stays, so the
    // crosspoint pressed stays under the pointer.
    onSelection({ rowId: "d1", columnId: "s1" });
    onSelection({ rowId: "d1", columnId: "s1" });
    expect(revealed).toEqual(["1/1"]);
    // The readout follows it each time.
    expect(active).toEqual([
      { destination: 1, source: 1 },
      { destination: 1, source: 1 },
      { destination: 1, source: 1 },
    ]);
    // The keyboard moves it: the view follows.
    onSelection({ rowId: "d31", columnId: "s1" });
    onSelection({ rowId: "d31", columnId: "s2" });
    expect(revealed).toEqual(["1/1", "31/1", "31/2"]);
  });

  it("scrolls to the end of the range when the active crosspoint stays: Shift and an arrow from one scrolled out of view, and an arrow that cannot move", () => {
    const { onSelection, revealed } = follower();
    onSelection({ rowId: "d1", columnId: "s1" }, { end: { rowId: "d1", columnId: "s1" } });
    expect(revealed).toEqual(["1/1"]);
    // The operator scrolls away, then presses Shift and Down: Hubble tells the same active
    // crosspoint with the end the key moved to, which the Matrix may not have drawn. The view goes
    // to it, so the range does not grow out of sight (review of round 9a).
    onSelection({ rowId: "d1", columnId: "s1" }, { end: { rowId: "d2", columnId: "s1" } });
    expect(revealed).toEqual(["1/1", "2/1"]);
    onSelection({ rowId: "d1", columnId: "s1" }, { end: { rowId: "d2", columnId: "s2" } });
    expect(revealed).toEqual(["1/1", "2/1", "2/2"]);
    // Left on the first column cannot move: the active crosspoint, its own end, comes back into
    // view.
    onSelection({ rowId: "d1", columnId: "s1" }, { end: { rowId: "d1", columnId: "s1" } });
    expect(revealed.at(-1)).toBe("1/1");
    // A Shift-press far below: the end is the crosspoint under the pointer, already in view, so
    // the view stays and the active crosspoint is not scrolled to.
    const before = revealed.length;
    onSelection({ rowId: "d1", columnId: "s1" }, { end: { rowId: "d39", columnId: "s38" } });
    expect(revealed.slice(before)).toEqual(["39/38"]);
    // An end that is no crosspoint is nothing to scroll to.
    onSelection({ rowId: "d1", columnId: "s1" }, { end: { rowId: "d4", columnId: "name" } });
    expect(revealed.slice(before)).toEqual(["39/38"]);
  });

  it("follows nothing selected, and scrolls to a crosspoint selected again after it", () => {
    const { onSelection, revealed, active } = follower();
    onSelection({ rowId: "d4", columnId: "s3" });
    onSelection(undefined);
    expect(active.at(-1)).toBeNull();
    onSelection({ rowId: "d4", columnId: "s3" });
    expect(revealed).toEqual(["4/3", "4/3"]);
    // A cell that is no crosspoint (a destination's name) is nothing to scroll to.
    onSelection({ rowId: "d4", columnId: "name" });
    expect(active.at(-1)).toBeNull();
    expect(revealed).toEqual(["4/3", "4/3"]);
  });
});

describe("a Shift-press on a Matrix without ranges (Salvos as Matrix)", () => {
  // Review of round 9b: Salvos as Matrix pressed the one crosspoint while the range showed every
  // row selected; without ranges a Shift-press only selects, as before Hubble's range press.
  it("only selects there; a plain press, Enter and Space still press, and Routes take the range", () => {
    expect(matrixTakesPress(false, { range: true })).toBe(false);
    expect(matrixTakesPress(false)).toBe(true);
    expect(matrixTakesPress(false, { range: false })).toBe(true);
    expect(matrixTakesPress(true, { range: true })).toBe(true);
    expect(matrixTakesPress(true)).toBe(true);
  });
});

describe("a search that matches nothing", () => {
  const words = (markup: string): string =>
    markup.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();
  it("on the Matrix says so in the lists' words, with Clear search", () => {
    const markup = renderToStaticMarkup(
      createElement(MatrixEmpty, {
        noun: "destinations",
        search: "zzzz",
        fedOnly: false,
        searched: true,
        onClear: () => undefined,
      }),
    );
    expect(words(markup)).toBe("No destinations match 'zzzz' Clear search");
    expect(markup).toContain('data-hubble-state="empty"');
  });
  it("on Names says so for the pane's own list, with Clear search", () => {
    const markup = renderToStaticMarkup(
      createElement(NamesNoMatch, {
        label: "sources",
        search: "zzzz",
        clearKey: "clear-source-names-search",
        onClear: () => undefined,
      }),
    );
    expect(words(markup)).toBe("No sources match 'zzzz' Clear search");
    expect(markup).toContain('data-hubble-state="empty"');
    expect(markup).toContain('role="status"');
    expect(markup).toContain('data-hubble-key="clear-source-names-search"');
  });
});
