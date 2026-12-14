import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_DESTINATIONS_LAYOUT,
  DestinationsLayoutInputSchema,
  readDestinationsLayout,
  withKeptLevel,
  withKeptLevels,
  withSourcesFolded,
  type DestinationsLayout,
} from "../src/destinations-layout.js";
import { PreferenceSaveQueue } from "../src/frontend/preference-save-queue.js";
import {
  draftRouteOverlays,
  failedCellReason,
  keptColumnIds,
  keptLevelsFromColumnIds,
  levelName,
  pickForSelection,
  routeCellKey,
  routePicksFromEdit,
  routesSheetColumns,
  sourcesFold,
  visibleSourceColumns,
} from "../src/frontend/routes-sheet-model.js";
import type { RouterDraftMapping } from "../src/frontend/router-state.js";
import { routerViewPreferences } from "../src/module.js";

const ultrix = routesSheetColumns(17, true);
const kumo = routesSheetColumns(1, false);
const folded = (keptLevels: number[]): DestinationsLayout => ({
  sourcesFolded: true,
  keptLevels,
});

describe("the Destinations layout as saved", () => {
  it("opens the first time: nothing saved is an open lane keeping nothing", () => {
    expect(readDestinationsLayout(undefined)).toEqual(
      DEFAULT_DESTINATIONS_LAYOUT,
    );
    expect(routerViewPreferences({}).destinations).toEqual({
      sourcesFolded: false,
      keptLevels: [],
    });
  });

  it("reads what was left, keeping the rest of the page's preferences", () => {
    expect(
      routerViewPreferences({
        view: "routes",
        tab: "settings",
        destinations: { sourcesFolded: true, keptLevels: [3, 1, 2] },
      }),
    ).toEqual({
      automaticTake: false,
      keyTextNumbers: false,
      view: "routes",
      tab: "settings",
      destinations: { sourcesFolded: true, keptLevels: [1, 2, 3] },
      matrix: {
        routes: { levelsOpen: null, tickedLevels: null },
        salvos: { levelsOpen: null, tickedLevels: null },
      },
    });
  });

  it("keeps today's saved view names: routes is Destinations and patch is Matrix", () => {
    expect(routerViewPreferences({ view: "routes" }).view).toBe("routes");
    expect(routerViewPreferences({ view: "patch" }).view).toBe("patch");
    expect(routerViewPreferences({ view: "matrix" }).view).toBe("patch");
  });

  it("reads a damaged copy as far as it can, and never fails the page", () => {
    expect(
      readDestinationsLayout({
        sourcesFolded: "yes",
        keptLevels: [2, 2, "x", 0, 300, 1.5, 4],
      }),
    ).toEqual({ sourcesFolded: false, keptLevels: [2, 4] });
    expect(readDestinationsLayout("folded")).toEqual(
      DEFAULT_DESTINATIONS_LAYOUT,
    );
  });

  it("saves exactly the two fields, in order and each once", () => {
    expect(
      DestinationsLayoutInputSchema.parse({
        sourcesFolded: true,
        keptLevels: [5, 2, 5],
      }),
    ).toEqual({ sourcesFolded: true, keptLevels: [2, 5] });
    expect(() =>
      DestinationsLayoutInputSchema.parse({
        sourcesFolded: true,
        keptLevels: [],
        zoom: 2,
      }),
    ).toThrow();
    expect(() =>
      DestinationsLayoutInputSchema.parse({
        sourcesFolded: true,
        keptLevels: [0],
      }),
    ).toThrow();
  });

  it("changes one thing at a time and keeps the same object when nothing changes", () => {
    const open = DEFAULT_DESTINATIONS_LAYOUT;
    expect(withSourcesFolded(open, false)).toBe(open);
    expect(withSourcesFolded(open, true)).toEqual(folded([]));
    expect(withKeptLevel(folded([3]), 1, true)).toEqual(folded([1, 3]));
    expect(withKeptLevel(folded([1, 3]), 1, false)).toEqual(folded([3]));
    const same = folded([1, 3]);
    expect(withKeptLevel(same, 3, true)).toBe(same);
    expect(withKeptLevels(same, [3, 1])).toBe(same);
    expect(withKeptLevels(same, [2])).toEqual(folded([2]));
  });
});

describe("the Sources lane", () => {
  it("heads each level with its name, L<n> until level names are joined in", () => {
    expect(levelName(4)).toBe("L4");
    expect(ultrix.map(({ label }) => label).slice(0, 4)).toEqual([
      "All",
      "L1",
      "L2",
      "L3",
    ]);
    expect(
      routesSheetColumns(2, true, (level) =>
        level === 1 ? "Video" : "Audio 1",
      ).map(({ label }) => label),
    ).toEqual(["All", "Video", "Audio 1"]);
  });

  it("folds only where there are levels: a one-level router has one Source column", () => {
    expect(sourcesFold(ultrix)).toBe(true);
    expect(sourcesFold(kumo)).toBe(false);
    expect(visibleSourceColumns(kumo, folded([]))).toBe(kumo);
  });

  it("shows every column open, and All with the kept levels folded", () => {
    expect(visibleSourceColumns(ultrix, DEFAULT_DESTINATIONS_LAYOUT)).toBe(
      ultrix,
    );
    expect(
      visibleSourceColumns(ultrix, folded([])).map(({ id }) => id),
    ).toEqual(["all"]);
    expect(
      visibleSourceColumns(ultrix, folded([2, 1, 30])).map(({ id }) => id),
    ).toEqual(["all", "level:1", "level:2"]);
  });

  it("speaks the kit's column ids for the kept columns, and reads its own choice back", () => {
    expect(keptColumnIds(ultrix, folded([3]))).toEqual(["all", "level:3"]);
    expect(
      keptLevelsFromColumnIds(ultrix, ["all", "level:5", "level:2", "nope"]),
    ).toEqual([2, 5]);
  });
});

describe("one pick for every selected destination", () => {
  const pick = {
    source: "choice",
    edits: [{ rowId: "2", columnId: "all", value: "7" }],
  };

  it("stages the picked source on each selected cell, on its own column's levels", () => {
    const batch = pickForSelection(pick, [
      { rowId: "2", columnId: "all" },
      { rowId: "3", columnId: "all" },
      { rowId: "4", columnId: "level:2" },
    ]);
    expect(batch.edits).toEqual([
      { rowId: "2", columnId: "all", value: "7" },
      { rowId: "3", columnId: "all", value: "7" },
      { rowId: "4", columnId: "level:2", value: "7" },
    ]);
    expect(routePicksFromEdit(batch, ultrix)).toEqual([
      { destination: 2, source: 7, levels: ultrix[0]!.levels },
      { destination: 3, source: 7, levels: ultrix[0]!.levels },
      { destination: 4, source: 7, levels: [2] },
    ]);
  });

  it("leaves a lone pick, a paste and Delete as they came", () => {
    expect(pickForSelection(pick, [])).toBe(pick);
    expect(pickForSelection(pick, [{ rowId: "2", columnId: "all" }])).toBe(
      pick,
    );
    const paste = { source: "paste", edits: pick.edits };
    expect(pickForSelection(paste, [{ rowId: "9", columnId: "all" }])).toBe(
      paste,
    );
    expect(routePicksFromEdit(paste, ultrix)).toBeNull();
  });
});

describe("a route that failed", () => {
  const draft = (
    status: RouterDraftMapping["status"],
    diagnostics: string[] = [],
  ) =>
    ({
      mappingId: "m",
      destination: 5,
      source: 3,
      levels: [1, 2],
      status,
      dispatchDiagnostics: diagnostics,
      targets: [],
    }) as unknown as RouterDraftMapping;

  it("keeps the source asked for in its cells, failed, with why", () => {
    const overlays = draftRouteOverlays([
      draft("failed", ["connection_unavailable"]),
    ]);
    expect(overlays.get(routeCellKey(5, 1))).toEqual({
      source: 3,
      phase: "failed",
      reason: "Failed: connection unavailable",
    });
    expect(
      failedCellReason(ultrix[0]!, (level) =>
        overlays.get(routeCellKey(5, level)),
      ),
    ).toBe("Failed: connection unavailable");
  });

  it("says when the router did not confirm it", () => {
    expect(
      draftRouteOverlays([draft("unconfirmed")]).get(routeCellKey(5, 2)),
    ).toMatchObject({
      phase: "failed",
      reason: "Not confirmed: the router did not confirm it",
    });
  });

  it("shows a staged route as staged and a confirmed one not at all", () => {
    expect(
      draftRouteOverlays([draft("staged")]).get(routeCellKey(5, 1))?.phase,
    ).toBe("staged");
    expect(draftRouteOverlays([draft("confirmed")]).size).toBe(0);
  });
});

describe("folding and ticking while a save is held", () => {
  const deferred = () => {
    let resolve!: () => void, reject!: (error: Error) => void;
    const promise = new Promise<void>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    return { promise, resolve, reject };
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  function setup() {
    const saves: {
      value: DestinationsLayout;
      held: ReturnType<typeof deferred>;
    }[] = [];
    const shown: DestinationsLayout[] = [];
    const failed = vi.fn();
    const queue = new PreferenceSaveQueue<DestinationsLayout>(
      DEFAULT_DESTINATIONS_LAYOUT,
      (value) => {
        const held = deferred();
        saves.push({ value, held });
        return held.promise;
      },
      (value) => shown.push(value),
      failed,
    );
    return { queue, saves, shown, failed };
  }

  it("shows the fold at once, takes a tick before the fold's save returns, and saves both in order", async () => {
    const { queue, saves, shown, failed } = setup();
    const fold = withSourcesFolded(DEFAULT_DESTINATIONS_LAYOUT, true);
    void queue.set(fold);
    expect(shown.at(-1)).toEqual(folded([]));
    const tick = withKeptLevel(queue.value, 2, true);
    void queue.set(tick);
    expect(shown.at(-1)).toEqual(folded([2]));
    await settle();
    expect(saves.map(({ value }) => value)).toEqual([fold]);
    saves[0]!.held.resolve();
    await settle();
    expect(saves.map(({ value }) => value)).toEqual([fold, tick]);
    saves[1]!.held.resolve();
    await settle();
    expect(queue.value).toEqual(folded([2]));
    expect(failed).not.toHaveBeenCalled();
  });

  it("puts the last saved layout back when a save fails and nothing newer waits", async () => {
    const { queue, saves, shown, failed } = setup();
    void queue.set(folded([]));
    await settle();
    saves[0]!.held.resolve();
    await settle();
    void queue.set(folded([4]));
    expect(shown.at(-1)).toEqual(folded([4]));
    await settle();
    saves[1]!.held.reject(new Error("The workspace refused this save."));
    await settle();
    expect(queue.value).toEqual(folded([]));
    expect(shown.at(-1)).toEqual(folded([]));
    expect(failed).toHaveBeenCalledWith("The workspace refused this save.");
  });

  it("keeps a newer choice when an earlier save fails", async () => {
    const { queue, saves, failed } = setup();
    void queue.set(folded([]));
    void queue.set(folded([1]));
    await settle();
    saves[0]!.held.reject(new Error("refused"));
    await settle();
    expect(queue.value).toEqual(folded([1]));
    saves[1]!.held.resolve();
    await settle();
    expect(queue.value).toEqual(folded([1]));
    expect(failed).toHaveBeenCalledOnce();
  });
});
