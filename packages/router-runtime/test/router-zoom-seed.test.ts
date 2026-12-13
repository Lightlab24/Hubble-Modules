import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  OLD_ROUTER_ZOOM_LEVELS,
  routerZoomSeed,
  withoutRouterZoom,
} from "../src/router-zoom-seed.js";
import {
  forgetRouterZoomSeed,
  KEPT_ZOOM_ANSWER_MS,
  offerRouterZoomSeed,
  seedSheetZoom,
} from "../src/frontend/zoom-seed.js";

/*
 * Owner decision 35: the Router zoom an earlier version saved in "router-view" (75 to 150%, the
 * whole page) seeds each sheet with no zoom of its own once, as the same percentage, and is then
 * taken out of the document. The module's half is in router-page-windows.test.ts, on all four
 * routers; the page's is measured in a Videohub preview opened from an older document.
 */

it("reads the old Router zoom as the percentage each sheet opens at", () => {
  expect(OLD_ROUTER_ZOOM_LEVELS).toEqual([75, 90, 100, 110, 125, 150]);
  expect(routerZoomSeed({ zoom: 75 })).toBe(0.75);
  expect(routerZoomSeed({ zoom: 90 })).toBe(0.9);
  expect(routerZoomSeed({ zoom: 110 })).toBe(1.1);
  expect(routerZoomSeed({ zoom: 125, view: "routes" })).toBe(1.25);
  expect(routerZoomSeed({ zoom: 150 })).toBe(1.5);
  // The old page read anything but its six steps as 100%: nothing to seed, but there to take out.
  expect(routerZoomSeed({ zoom: 100 })).toBe(1);
  expect(routerZoomSeed({ zoom: 80 })).toBe(1);
  expect(routerZoomSeed({ zoom: "big" })).toBe(1);
  expect(routerZoomSeed({ zoom: null })).toBe(1);
  // A newer document has none.
  expect(routerZoomSeed({ view: "routes" })).toBeNull();
  expect(routerZoomSeed({})).toBeNull();
  expect(routerZoomSeed(null)).toBeNull();
  expect(routerZoomSeed([125])).toBeNull();
});

it("takes the old Router zoom out of the document and keeps the rest", () => {
  const older = {
    zoom: 125,
    view: "routes",
    tab: "salvos",
    keyTextNumbers: true,
    matrix: { routes: { levelsOpen: false, tickedLevels: [1] } },
  };
  const before = structuredClone(older);
  expect(withoutRouterZoom(older)).toEqual({
    view: "routes",
    tab: "salvos",
    keyTextNumbers: true,
    matrix: { routes: { levelsOpen: false, tickedLevels: [1] } },
  });
  expect(older).toEqual(before);
  expect(withoutRouterZoom({ zoom: "big" })).toEqual({});
  // Nothing to take out: nothing is saved.
  expect(withoutRouterZoom({ view: "routes" })).toBeNull();
  expect(withoutRouterZoom(null)).toBeNull();
  expect(withoutRouterZoom([])).toBeNull();
});

/** Frames run when the test says, in the order they were asked for, as a browser runs them. */
let frames: Map<number, FrameRequestCallback>;
let nextFrame: number;
const runFrame = () => {
  const due = [...frames];
  frames.clear();
  for (const [, callback] of due) callback(0);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  frames = new Map();
  nextFrame = 1;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(nextFrame, callback);
    return nextFrame++;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    frames.delete(id);
  });
});
afterEach(() => {
  forgetRouterZoomSeed();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/**
 * A sheet's viewport as Hubble mounts it, with `kept` the zoom HubDash keeps for it: laid out in
 * the frame after the mount when Hubble has HubDash's answer already, or in the frame after the
 * answer when it comes `answer` ms later.
 */
function sheet(kept?: number, answer?: number) {
  let ratio = 1;
  const open = () =>
    requestAnimationFrame(() => {
      ratio = kept!;
    });
  if (kept !== undefined) {
    if (answer === undefined) open();
    else setTimeout(open, answer);
  }
  return {
    ratio: () => ratio,
    zoomTo: vi.fn((next: number) => {
      ratio = next;
      return next;
    }),
  };
}

/** Lets time pass, running each frame due, until `ms` have gone by. */
const pass = (ms: number) => {
  for (let gone = 0; gone < ms; gone += 16) {
    vi.advanceTimersByTime(16);
    runFrame();
  }
};

it("opens the page's first sheet with no zoom of its own at the seed, once Hubble would have had HubDash's answer", () => {
  const taken = vi.fn();
  offerRouterZoomSeed(1.25, taken);
  const matrix = sheet();
  seedSheetZoom("matrix", matrix);
  runFrame();
  expect(matrix.zoomTo).not.toHaveBeenCalled();
  pass(KEPT_ZOOM_ANSWER_MS - 32);
  expect(matrix.zoomTo).not.toHaveBeenCalled();
  expect(taken).not.toHaveBeenCalled();
  pass(48);
  expect(matrix.zoomTo).toHaveBeenCalledWith(1.25, { anchor: { x: 0, y: 0 } });
  expect(matrix.ratio()).toBe(1.25);
  expect(taken).toHaveBeenCalledTimes(1);
});

it("leaves a sheet at the zoom of its own that Hubble lays out after the sheet's first frame", () => {
  // The Videohub preview: HubDash's answer came 15 to 25ms after the Matrix mounted.
  const taken = vi.fn();
  offerRouterZoomSeed(1.25, taken);
  const matrix = sheet(1.5, 25);
  seedSheetZoom("matrix", matrix);
  runFrame();
  expect(matrix.ratio()).toBe(1);
  pass(KEPT_ZOOM_ANSWER_MS + 32);
  expect(matrix.zoomTo).not.toHaveBeenCalled();
  expect(matrix.ratio()).toBe(1.5);
  expect(taken).toHaveBeenCalledTimes(1);
});

it("leaves a sheet with a zoom of its own laid out in its first frame at it, and the old zoom still leaves", () => {
  const taken = vi.fn();
  offerRouterZoomSeed(1.5, taken);
  const routes = sheet(0.9);
  seedSheetZoom("routes", routes);
  runFrame();
  expect(routes.zoomTo).not.toHaveBeenCalled();
  expect(routes.ratio()).toBe(0.9);
  expect(taken).toHaveBeenCalledTimes(1);
});

it("seeds every sheet the page shows while it is open, each once, the later ones in their first frame", () => {
  const taken = vi.fn();
  offerRouterZoomSeed(0.75, taken);
  const matrix = sheet();
  seedSheetZoom("matrix", matrix);
  pass(KEPT_ZOOM_ANSWER_MS + 32);
  expect(matrix.ratio()).toBe(0.75);
  // The Names tab, opened later in the same page: Hubble has its answer by now.
  const sources = sheet();
  const destinations = sheet(1.1);
  seedSheetZoom("names-sources", sources);
  seedSheetZoom("names-destinations", destinations);
  runFrame();
  expect(sources.zoomTo).toHaveBeenCalledWith(0.75, { anchor: { x: 0, y: 0 } });
  expect(destinations.zoomTo).not.toHaveBeenCalled();
  expect(destinations.ratio()).toBe(1.1);
  // The Matrix put back to 100% and shown again: it is not seeded twice.
  const again = sheet();
  seedSheetZoom("matrix", again);
  pass(64);
  expect(again.zoomTo).not.toHaveBeenCalled();
  expect(taken).toHaveBeenCalledTimes(1);
});

it("leaves a sheet the operator zooms while Hubble's answer may still come", () => {
  const taken = vi.fn();
  offerRouterZoomSeed(1.25, taken);
  const matrix = sheet();
  seedSheetZoom("matrix", matrix);
  runFrame();
  matrix.zoomTo(0.9);
  matrix.zoomTo.mockClear();
  pass(KEPT_ZOOM_ANSWER_MS + 32);
  expect(matrix.zoomTo).not.toHaveBeenCalled();
  expect(matrix.ratio()).toBe(0.9);
  expect(taken).toHaveBeenCalledTimes(1);
});

it("gives a sheet taken away before its chance that chance when it is shown again", () => {
  const taken = vi.fn();
  offerRouterZoomSeed(1.1, taken);
  const salvo = sheet();
  const stop = seedSheetZoom("salvo", salvo);
  runFrame();
  stop();
  pass(KEPT_ZOOM_ANSWER_MS + 32);
  expect(salvo.zoomTo).not.toHaveBeenCalled();
  expect(taken).not.toHaveBeenCalled();
  const shown = sheet();
  seedSheetZoom("salvo", shown);
  runFrame();
  expect(shown.zoomTo).toHaveBeenCalledWith(1.1, { anchor: { x: 0, y: 0 } });
  expect(taken).toHaveBeenCalledTimes(1);
});

it("zooms nothing for an old 100%, but still takes it out", () => {
  const taken = vi.fn();
  offerRouterZoomSeed(1, taken);
  const matrix = sheet();
  seedSheetZoom("matrix", matrix);
  pass(KEPT_ZOOM_ANSWER_MS + 32);
  expect(matrix.zoomTo).not.toHaveBeenCalled();
  expect(taken).toHaveBeenCalledTimes(1);
});

it("does nothing for a newer document, which has no old zoom", () => {
  const taken = vi.fn();
  offerRouterZoomSeed(null, taken);
  offerRouterZoomSeed(undefined, taken);
  const matrix = sheet();
  seedSheetZoom("matrix", matrix);
  pass(KEPT_ZOOM_ANSWER_MS + 32);
  expect(matrix.zoomTo).not.toHaveBeenCalled();
  expect(taken).not.toHaveBeenCalled();
});

it("reads the page's own sources: every sheet the Router page mounts has its chance", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (file: string) =>
    readFileSync(new URL(`../src/frontend/${file}`, import.meta.url), "utf8");
  // The Destinations, salvo and Names sheets mount through useSheetViewport, the two Matrices
  // through MatrixView; both give the controls they are handed to seedSheetZoom.
  expect(read("sheet-viewport.ts")).toMatch(/seedSheetZoom\(name, controls\)/);
  expect(read("MatrixView.tsx")).toMatch(/seedSheetZoom\(sheetName, controls\)/);
  expect(read("main.tsx")).toMatch(
    /offerRouterZoomSeed\(settings\.zoomSeed,[\s\S]{0,80}bridge\.call\("zoom-seeded"\)/,
  );
  // Every other sheet goes through one of the two.
  for (const file of [
    "RoutesSheet.tsx",
    "SalvoSheet.tsx",
    "NamesView.tsx",
    "SalvosView.tsx",
    "RouterView.tsx",
  ])
    expect(read(file)).not.toMatch(/mountSpreadsheetViewport\(/);
});
