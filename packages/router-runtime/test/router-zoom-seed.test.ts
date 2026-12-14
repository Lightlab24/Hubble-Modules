import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import { seedSpreadsheetZoom } from "@hubble/module-sdk/spreadsheet-controls";
import {
  OLD_ROUTER_ZOOM_LEVELS,
  routerZoomSeed,
  withoutRouterZoom,
} from "../src/router-zoom-seed.js";
import { offerRouterZoomSeed } from "../src/frontend/zoom-seed.js";
import { ROUTER_SHEET_NAMES } from "../src/frontend/sheet-viewport.js";

vi.mock(import("@hubble/module-sdk/spreadsheet-controls"), async (actual) => ({
  ...(await actual()),
  seedSpreadsheetZoom: vi.fn(),
}));
const seed = vi.mocked(seedSpreadsheetZoom);
beforeEach(() => {
  seed.mockReset();
});

/*
 * Owner decision 35: the Router zoom an earlier version saved in "router-view" (75 to 150%, the
 * whole page) seeds every sheet of the page with no zoom of its own once, as the same percentage,
 * and is then taken out of the document. Hubble keeps the seed (its seedSpreadsheetZoom, proven
 * in Hubble's module-sheet-zoom-seed.test.ts and the K5 pan and zoom spec); the page hands it
 * every sheet name and takes the old zoom out once Hubble has kept it. The module's half is in
 * router-page-windows.test.ts, on all four routers, with a later opening of a sheet not shown in
 * the first; the whole is measured in a Videohub preview opened from an older document on host
 * assets built from Hubble with the seed.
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

const source = (file: string) =>
  readFileSync(new URL(`../src/frontend/${file}`, import.meta.url), "utf8");

it("names every sheet the Router page keeps a zoom under, each once", () => {
  expect([...ROUTER_SHEET_NAMES].sort()).toEqual(
    [
      "matrix",
      "names-destinations",
      "names-levels",
      "names-sources",
      "routes",
      "salvo",
      "salvo-matrix",
    ].sort(),
  );
  // Each name the page's sheets are mounted under is one of them: useSheetViewport's `name`
  // and MatrixView's `sheetName`, by default and as passed, a choice between two included.
  const used = new Set<string>();
  for (const file of [
    "RoutesSheet.tsx",
    "SalvoSheet.tsx",
    "NamesView.tsx",
    "SalvosView.tsx",
    "RouterView.tsx",
    "MatrixView.tsx",
  ])
    for (const [, given] of source(file).matchAll(
      /\b(?:name|sheetName)(?:: | = |=)\{?((?:[^\n},(]*\? )?"[^\n},(]*)/gu,
    ))
      for (const [, name] of given!
        .replaceAll(/===\s*"[^"]*"/gu, "")
        .matchAll(/"([a-z-]+)"/gu))
        used.add(name!);
  expect([...used].sort()).toEqual([...ROUTER_SHEET_NAMES].sort());
});

it("hands Hubble every sheet name with the old zoom before any sheet mounts, and takes the old zoom out once Hubble has kept it", async () => {
  let keep!: (seeded: boolean) => void;
  seed.mockReturnValue(
    new Promise<boolean>((resolve) => {
      keep = resolve;
    }),
  );
  const taken = vi.fn();
  const offered = offerRouterZoomSeed(1.25, taken);
  expect(seed).toHaveBeenCalledTimes(1);
  expect(seed).toHaveBeenCalledWith({
    sheets: ROUTER_SHEET_NAMES,
    ratio: 1.25,
  });
  // Not before Hubble has kept it: a page closed meanwhile leaves the old zoom for the next.
  await Promise.resolve();
  expect(taken).not.toHaveBeenCalled();
  keep(true);
  await offered;
  expect(taken).toHaveBeenCalledTimes(1);
});

it("keeps the old zoom when Hubble could not tell which sheets have a zoom kept, or has no seed", async () => {
  const taken = vi.fn();
  seed.mockResolvedValue(false);
  await offerRouterZoomSeed(1.5, taken);
  seed.mockRejectedValue(new Error("Host does not supply module-page-kit-v1"));
  await offerRouterZoomSeed(0.75, taken);
  expect(seed).toHaveBeenCalledTimes(2);
  expect(taken).not.toHaveBeenCalled();
});

it("takes an old 100% out through Hubble too, which keeps nothing for it, and does nothing for a newer document", async () => {
  const taken = vi.fn();
  seed.mockResolvedValue(true);
  await offerRouterZoomSeed(1, taken);
  expect(seed).toHaveBeenCalledWith({ sheets: ROUTER_SHEET_NAMES, ratio: 1 });
  expect(taken).toHaveBeenCalledTimes(1);
  seed.mockClear();
  await offerRouterZoomSeed(null, taken);
  await offerRouterZoomSeed(undefined, taken);
  await offerRouterZoomSeed("125", taken);
  expect(seed).not.toHaveBeenCalled();
  expect(taken).toHaveBeenCalledTimes(1);
});

it("reads the page's own sources: the seed goes to Hubble from the page's first script, and no sheet zooms itself to it or waits on Hubble's timing", () => {
  const main = source("main.tsx");
  expect(main).toMatch(
    /offerRouterZoomSeed\(settings\.zoomSeed,[\s\S]{0,80}bridge\.call\("zoom-seeded"\)/,
  );
  // Before the page is drawn, so before any sheet mounts.
  expect(main.indexOf("offerRouterZoomSeed(settings.zoomSeed")).toBeLessThan(
    main.lastIndexOf("root.render("),
  );
  expect(source("zoom-seed.ts")).not.toMatch(
    /setTimeout|requestAnimationFrame|zoomTo/u,
  );
  for (const file of ["sheet-viewport.ts", "MatrixView.tsx"])
    expect(source(file)).not.toMatch(/from "\.\/zoom-seed\.js"/u);
});
