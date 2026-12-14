// mountSpreadsheetViewport hides a named sheet's box (data-hubble-sheet-opening) until Hubble's
// runtime has laid it out at its zoom, when HubDash has said at the page's start that the sheet
// opens at a zoom other than 100% and the runtime has not loaded yet (Hubble's review of round
// 10a: a router's Matrix kept at 150% was drawn at 100% for about 170ms, then at 150%). The page
// is a stand-in: a custom page's address and a parent that answers the zoom question as HubDash
// does. The runtime cannot load here, so each mount fails, and the mark is taken off again.
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const PAGE =
  "http://127.0.0.1:4100/api/module-pages/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/ui/index.html";

/** A box that records its attributes, as the page's element would. */
function box() {
  const attributes = new Map<string, string>();
  return {
    attributes,
    setAttribute: (name: string, value: string) => void attributes.set(name, value),
    removeAttribute: (name: string) => void attributes.delete(name),
    hasAttribute: (name: string) => attributes.has(name),
  };
}

let asked: { type: string; read?: boolean }[] = [];
/** HubDash's answer to the page's question: the zooms it keeps, or nothing at all. */
let answer: Record<string, number> | null = null;

beforeEach(() => {
  vi.resetModules();
  asked = [];
  answer = null;
  const parent = {
    postMessage(message: { type: string; read?: boolean }, _origin: string, ports?: MessagePort[]) {
      asked.push(message);
      if (answer !== null) ports?.[0]?.postMessage({ zooms: answer });
    },
  };
  vi.stubGlobal("window", { parent });
  vi.stubGlobal("location", new URL(PAGE));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The SDK as a page loads it, once HubDash's answer has come. */
async function load() {
  const sdk = await import("../src/spreadsheet-controls.js");
  await new Promise((resolve) => setTimeout(resolve, 20));
  return sdk;
}

it("asks HubDash once as it loads, and hides a sheet kept at another zoom until the runtime mounts it", async () => {
  answer = { matrix: 1.5, routes: 1 };
  const sdk = await load();
  expect(asked).toEqual([{ type: "hubble.module.spreadsheet.zoom.v1", read: true }]);
  const matrix = box();
  const mounting = sdk.mountSpreadsheetViewport({
    root: box() as unknown as HTMLElement,
    viewport: matrix as unknown as HTMLElement,
    sheet: "matrix",
  });
  // At once, in the call the page makes as it draws the sheet.
  expect(matrix.hasAttribute("data-hubble-sheet-opening")).toBe(true);
  await expect(mounting).rejects.toThrow();
  // The runtime could not mount it: shown again.
  expect(matrix.hasAttribute("data-hubble-sheet-opening")).toBe(false);
});

it("leaves a sheet at 100%, one with no name and one with no answer as they are", async () => {
  answer = { matrix: 1.5, routes: 1 };
  const sdk = await load();
  for (const sheet of ["routes", "salvo", undefined]) {
    const viewport = box();
    const mounting = sdk.mountSpreadsheetViewport({
      root: box() as unknown as HTMLElement,
      viewport: viewport as unknown as HTMLElement,
      ...(sheet === undefined ? {} : { sheet }),
    });
    expect(viewport.hasAttribute("data-hubble-sheet-opening"), String(sheet)).toBe(false);
    await expect(mounting).rejects.toThrow();
  }
  // HubDash said nothing: nothing is hidden.
  vi.resetModules();
  answer = null;
  const quiet = await load();
  const matrix = box();
  const mounting = quiet.mountSpreadsheetViewport({
    root: box() as unknown as HTMLElement,
    viewport: matrix as unknown as HTMLElement,
    sheet: "matrix",
  });
  expect(matrix.hasAttribute("data-hubble-sheet-opening")).toBe(false);
  await expect(mounting).rejects.toThrow();
});

it("hides a sheet the page seeds at another zoom, when none is kept for it", async () => {
  answer = { matrix: 1 };
  const sdk = await load();
  await expect(
    sdk.seedSpreadsheetZoom({ sheets: ["routes", "matrix"], ratio: 1.25 }),
  ).rejects.toThrow();
  const routes = box();
  const mounting = sdk.mountSpreadsheetViewport({
    root: box() as unknown as HTMLElement,
    viewport: routes as unknown as HTMLElement,
    sheet: "routes",
  });
  expect(routes.hasAttribute("data-hubble-sheet-opening")).toBe(true);
  await expect(mounting).rejects.toThrow();
  // A sheet with a zoom of its own kept, 100% here, keeps it: not hidden.
  const matrix = box();
  const kept = sdk.mountSpreadsheetViewport({
    root: box() as unknown as HTMLElement,
    viewport: matrix as unknown as HTMLElement,
    sheet: "matrix",
  });
  expect(matrix.hasAttribute("data-hubble-sheet-opening")).toBe(false);
  await expect(kept).rejects.toThrow();
});

it("hides the sheets of every seed call, as Hubble's runtime keeps every call, not only the last", async () => {
  // Cyanview seeds Devices at 150% and Camera Configuration at 80% in two calls, one per zoom
  // (merge 12's notes, item 1). Before, only the last call's sheets were hidden, so Devices was
  // drawn at 100% and then jumped to 150%.
  answer = {};
  const sdk = await load();
  const seeds: [string[], number][] = [
    [["devices", "twice", "later"], 1.5],
    [["cameras", "twice"], 0.8],
    // 100% and a zoom outside 10% to 400% keep nothing in Hubble, so they hide nothing here and
    // leave a sheet free for a later call.
    [["level", "later"], 1],
    [["wide"], 5],
    [["level"], 1.25],
  ];
  for (const [sheets, ratio] of seeds)
    await expect(sdk.seedSpreadsheetZoom({ sheets, ratio })).rejects.toThrow();
  const hidden: Record<string, boolean> = {};
  for (const sheet of ["devices", "cameras", "twice", "later", "level", "wide", "other"]) {
    const viewport = box();
    const mounting = sdk.mountSpreadsheetViewport({
      root: box() as unknown as HTMLElement,
      viewport: viewport as unknown as HTMLElement,
      sheet,
    });
    hidden[sheet] = viewport.hasAttribute("data-hubble-sheet-opening");
    await expect(mounting).rejects.toThrow();
  }
  expect(hidden).toEqual({
    devices: true,
    cameras: true,
    // Named in the first two calls: it keeps the first call's 150%, as Hubble's runtime does.
    twice: true,
    // Seeded at 150% first; the later 100% call does not take it back.
    later: true,
    // 100% first, which keeps nothing, then 125%.
    level: true,
    wide: false,
    other: false,
  });
});
