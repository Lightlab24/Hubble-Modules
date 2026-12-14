/**
 * How tall the timeline is in a window (graph-fit.ts), and how its size is kept with the window's
 * place (place.ts). The grip itself, real drags and real windows are checked in tools/graph-check.mjs
 * against the real page.
 */
import { describe, expect, it } from "vitest";
import { CHART_MIN, CHART_WITH_CONTROLS, DEFAULT_CHART, defaultHeight, dragGraph, fitGraph, FOLD_SNAP, type GraphRoom } from "../src/graph-fit.js";
import { MOST_PANES, readPlace } from "../src/place.js";
import { tickStep } from "../src/timeline.js";

/**
 * A wide window: the timeline folded is 52 px, its controls one line of 32 px, and the list's
 * header and two rows 160 px: 8 px of bare sheet, the lane's name and the column names (38 px
 * each) and two of Hubble's 38 px sheet rows.
 */
const room = (height: number, controls = 32): GraphRoom => ({ room: height, folded: 52, controls, listMin: 160 });

describe("the timeline's size in a window", () => {
  it("starts at the size it always had, with its controls, where there is room", () => {
    const fit = fitGraph(undefined, false, room(700));
    expect(fit).toMatchObject({ height: 52 + DEFAULT_CHART + 32, chart: DEFAULT_CHART, controls: true, folded: false, squeezed: false });
    expect(defaultHeight(room(700))).toBe(fit.height);
    expect(fit.min).toBe(52 + CHART_MIN);
    expect(fit.max).toBe(700 - 160);
  });

  it("keeps the size dragged to whatever the window, as far as the window has room", () => {
    expect(fitGraph(150, false, room(700))).toMatchObject({ height: 150, folded: false });
    expect(fitGraph(150, false, room(2000))).toMatchObject({ height: 150 });
    // A taller size than the window allows leaves the list its header and two rows.
    expect(fitGraph(900, false, room(700))).toMatchObject({ height: 540, chart: 540 - 52 - 32 });
    // Smaller than the smallest is the smallest.
    expect(fitGraph(60, false, room(700))).toMatchObject({ height: 52 + CHART_MIN, chart: CHART_MIN });
  });

  it("gives way as the window gets shorter, and folds to its line once even its smallest won't fit", () => {
    const windows = [800, 600, 450, 330, 300, 269, 268, 267, 200];
    const heights = windows.map((height) => fitGraph(undefined, false, room(height)));
    // The size it always had while there is room, then less, never leaving the list less than its header and two rows.
    expect(heights.map((fit) => (fit.folded ? 0 : fit.height))).toEqual([274, 274, 274, 170, 140, 109, 108, 0, 0]);
    for (const [index, fit] of heights.entries()) if (!fit.folded) expect(windows[index]! - fit.height).toBeGreaterThanOrEqual(160);
    expect(heights.at(-1)).toMatchObject({ height: 52, chart: 0, controls: false, squeezed: true });
    // Folded for the window, not by the person: the size dragged to comes back with a taller window.
    expect(fitGraph(200, false, room(210))).toMatchObject({ folded: true, squeezed: true });
    expect(fitGraph(200, false, room(800))).toMatchObject({ height: 200, folded: false });
  });

  it("drops its row of controls when the bars would be small beside it, and keeps the bars", () => {
    const at = (height: number, controls = 32) => fitGraph(height, false, room(2000, controls));
    expect(at(52 + 32 + CHART_WITH_CONTROLS)).toMatchObject({ controls: true, chart: CHART_WITH_CONTROLS });
    expect(at(52 + 32 + CHART_WITH_CONTROLS - 1)).toMatchObject({ controls: false, chart: 32 + CHART_WITH_CONTROLS - 1 });
    // A narrow window wraps the controls onto two lines, so they need a taller timeline to show.
    expect(at(200, 64)).toMatchObject({ controls: false, chart: 148 });
    expect(at(52 + 64 + CHART_WITH_CONTROLS, 64)).toMatchObject({ controls: true, chart: CHART_WITH_CONTROLS });
  });

  it("shows only its line while hidden, whatever the room", () => {
    expect(fitGraph(300, true, room(2000))).toMatchObject({ height: 52, chart: 0, controls: false, folded: true, squeezed: false });
    expect(fitGraph(undefined, true, room(200))).toMatchObject({ folded: true, squeezed: false });
  });

  it("follows a drag on its grip, hiding the graph once dragged down to its line", () => {
    const r = room(700);
    expect(dragGraph(300, r)).toEqual({ hidden: false, height: 300 });
    expect(dragGraph(300.6, r)).toEqual({ hidden: false, height: 301 });
    // Past the tallest the list's two rows still show; below the smallest it stays at the smallest
    // until it is nearly down to its line, then it hides.
    expect(dragGraph(5000, r)).toEqual({ hidden: false, height: 540 });
    expect(dragGraph(52 + FOLD_SNAP + 1, r)).toEqual({ hidden: false, height: 52 + CHART_MIN });
    expect(dragGraph(52 + FOLD_SNAP, r)).toEqual({ hidden: true });
    expect(dragGraph(-40, r)).toEqual({ hidden: true });
  });
});

describe("the timeline's ms lines", () => {
  it("are five on a timeline of the size it always had, and fewer as it gets smaller", () => {
    expect(tickStep(40)).toBe(10);
    expect(tickStep(40, 5)).toBe(10);
    expect(tickStep(40, 2)).toBe(20);
    expect(tickStep(25, 1)).toBe(25);
  });
});

describe("the timeline's size in a window's place", () => {
  it("is kept with the place, and anything that isn't one is left out", () => {
    expect(readPlace({ span: "10m", graphHeight: 120.4, graphHidden: true })).toEqual({ span: "10m", graphHeight: 120, graphHidden: true });
    expect(readPlace({ span: "10m", graphHeight: 120, graphHidden: false })).toEqual({ span: "10m", graphHeight: 120 });
    expect(readPlace({ span: "10m", graphHeight: 10 })).toEqual({ span: "10m" });
    expect(readPlace({ span: "10m", graphHeight: 9000 })).toEqual({ span: "10m" });
    expect(readPlace({ span: "10m", graphHeight: "120", graphHidden: "true" })).toEqual({ span: "10m" });
    expect(readPlace({ span: "10m", graphHeight: Number.NaN })).toEqual({ span: "10m" });
  });
});

describe("a window's panes and where its timeline is, in its place", () => {
  it("are kept with the place, and anything that isn't one is left out", () => {
    expect(readPlace({ span: "10m", sheetId: "cams", panes: ["rios"], dock: "right" })).toEqual({ span: "10m", sheetId: "cams", panes: ["rios"], dock: "right" });
    // Up to four panes: the first is sheetId, so three more at most.
    expect(readPlace({ span: "10m", panes: ["a", "b", "c", "d", "e"] })).toEqual({ span: "10m", panes: ["a", "b", "c"] });
    expect(readPlace({ span: "10m", panes: ["a", "", 4, "x".repeat(97), "b"] })).toEqual({ span: "10m", panes: ["a", "b"] });
    expect(readPlace({ span: "10m", panes: [], dock: "bottom" })).toEqual({ span: "10m" });
    expect(readPlace({ span: "10m", panes: "rios", dock: true })).toEqual({ span: "10m" });
    expect(MOST_PANES).toBe(4);
  });
});
