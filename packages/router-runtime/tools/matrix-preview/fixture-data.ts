import type {
  MatrixEndpoint,
  MatrixLevel,
} from "../../src/frontend/matrix-model.js";

/** Simulated routers for the Matrix view's preview. Nothing here reaches equipment. */
export interface FixtureRouter {
  readonly title: string;
  readonly destinations: readonly MatrixEndpoint[];
  readonly sources: readonly MatrixEndpoint[];
  readonly levels: readonly MatrixLevel[];
  /** destination → level → source */
  readonly routes: ReadonlyMap<number, ReadonlyMap<number, number>>;
}

export type FixtureRouterName = "ultrix" | "kumo" | "big";

const ULTRIX_SOURCES = [
  "CAM 1",
  "CAM 2",
  "CAM 3",
  "CAM 4",
  "CAM 5",
  "CAM 6",
  "PGM",
  "CLEAN",
  "REPLAY A",
  "REPLAY B",
  "GFX 1",
  "GFX 2",
  "VTR A",
  "VTR B",
  "DIT 1",
  "DIT 2",
  "QC SCOPE",
  "MULTIVIEW",
  "BARS",
  "BLACK",
];
const ULTRIX_DESTINATIONS = [
  "DIR MON 1",
  "DIR MON 2",
  "DP MON",
  "VTR MON",
  "CLIENT 1",
  "CLIENT 2",
  "VILLAGE L",
  "VILLAGE R",
  "DIT QC",
  "REC 1",
  "REC 2",
  "STREAM ENC",
  "LED WALL",
  "MV IN 1",
  "MV IN 2",
  "MV IN 3",
  "MV IN 4",
  "SCRIPT MON",
];

function named(
  count: number,
  names: readonly string[],
  prefix: string,
): MatrixEndpoint[] {
  return Array.from({ length: count }, (_, index) => ({
    address: index + 1,
    label: names[index] ?? `${prefix} ${String(index + 1)}`,
  }));
}

function levelsOf(count: number): MatrixLevel[] {
  return Array.from({ length: count }, (_, index) => ({
    level: index + 1,
    name: count === 1 ? "Level 1" : index === 0 ? "Video" : `Audio ${String(index)}`,
  }));
}

function allLevels(
  count: number,
  source: number,
  breakaway?: { readonly video: number; readonly audio: number },
): Map<number, number> {
  return new Map(
    Array.from({ length: count }, (_, index) => [
      index + 1,
      breakaway === undefined
        ? source
        : index === 0
          ? breakaway.video
          : breakaway.audio,
    ]),
  );
}

export function fixtureRouter(name: FixtureRouterName): FixtureRouter {
  if (name === "kumo") {
    const routes = new Map<number, Map<number, number>>();
    for (let destination = 1; destination <= 32; destination += 1)
      routes.set(destination, allLevels(1, ((destination * 7) % 32) + 1));
    return {
      title: "AJA KUMO 3232 · simulated · Sources 1–32 · Destinations 1–32 · One level",
      destinations: named(32, ULTRIX_DESTINATIONS, "DST"),
      sources: named(32, ULTRIX_SOURCES, "SRC"),
      levels: levelsOf(1),
      routes,
    };
  }
  if (name === "big") {
    const routes = new Map<number, Map<number, number>>();
    for (let destination = 1; destination <= 160; destination += 1)
      routes.set(
        destination,
        destination % 9 === 0
          ? allLevels(17, 0, {
              video: ((destination * 13) % 160) + 1,
              audio: ((destination * 29) % 160) + 1,
            })
          : allLevels(17, ((destination * 13) % 160) + 1),
      );
    return {
      title: "Large router · simulated · 160 × 160 · 17 levels",
      destinations: named(160, ULTRIX_DESTINATIONS, "DST"),
      sources: named(160, ULTRIX_SOURCES, "SRC"),
      levels: levelsOf(17),
      routes,
    };
  }
  // A Ross Ultrix as the design's pictures show it: two destinations broken away.
  const feeds: Record<number, number | { video: number; audio: number }> = {
    1: 1,
    2: 2,
    3: 7,
    4: { video: 7, audio: 13 },
    5: 7,
    6: 7,
    7: 7,
    8: 8,
    9: { video: 15, audio: 16 },
    10: 7,
    11: 8,
    12: 7,
    13: 11,
    14: 1,
    15: 2,
    16: 3,
    17: 4,
    18: 7,
  };
  const routes = new Map<number, Map<number, number>>();
  for (let destination = 1; destination <= 40; destination += 1) {
    const feed = feeds[destination] ?? 20;
    routes.set(
      destination,
      typeof feed === "number" ? allLevels(17, feed) : allLevels(17, 0, feed),
    );
  }
  return {
    title: "Ross Ultrix · Truck A · simulated · Sources 1–40 · Destinations 1–40 · Levels 1–17",
    destinations: named(40, ULTRIX_DESTINATIONS, "DST"),
    sources: named(40, ULTRIX_SOURCES, "SRC"),
    levels: levelsOf(17),
    routes,
  };
}
