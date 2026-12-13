import { describe, expect, it } from "vitest";

import {
  DEFAULT_MATRIX_LAYOUT,
  MatrixLayoutInputSchema,
  matrixLayoutJson,
  readMatrixLayout,
  tickedLevelsOf,
  withLevelsOpen,
  withTickedLevels,
} from "../src/matrix-layout.js";

const FOUR = [1, 2, 3, 4];

describe("the Matrix's saved Levels panels", () => {
  it("reads an older file, with no matrix, as the page was: every level, open as the width says", () => {
    expect(readMatrixLayout(undefined)).toEqual(DEFAULT_MATRIX_LAYOUT);
    expect(readMatrixLayout({})).toEqual({
      routes: { levelsOpen: null, tickedLevels: null },
      salvos: { levelsOpen: null, tickedLevels: null },
    });
    expect(tickedLevelsOf(readMatrixLayout(undefined).routes, FOUR)).toBe(FOUR);
  });

  it("reads a damaged part as unset, and keeps the other", () => {
    expect(
      readMatrixLayout({
        routes: { levelsOpen: "no", tickedLevels: [3, 1, 1, "x", 0, 2.5] },
        salvos: 7,
      }),
    ).toEqual({
      routes: { levelsOpen: null, tickedLevels: [1, 3] },
      salvos: { levelsOpen: null, tickedLevels: null },
    });
    expect(readMatrixLayout("matrix")).toEqual(DEFAULT_MATRIX_LAYOUT);
  });

  it("saves every level as null, so a level the router gains is ticked too", () => {
    let layout = withTickedLevels(
      DEFAULT_MATRIX_LAYOUT,
      "routes",
      [2, 1],
      FOUR,
    );
    expect(layout.routes.tickedLevels).toEqual([1, 2]);
    expect(layout.salvos).toBe(DEFAULT_MATRIX_LAYOUT.salvos);
    expect(tickedLevelsOf(layout.routes, [1, 2, 3, 4, 5])).toEqual([1, 2]);
    // A saved level the router no longer has is left out.
    expect(tickedLevelsOf(layout.routes, [2, 3])).toEqual([2]);
    layout = withTickedLevels(layout, "routes", FOUR, FOUR);
    expect(layout.routes.tickedLevels).toBeNull();
    expect(withTickedLevels(layout, "routes", FOUR, FOUR)).toBe(layout);
    expect(
      withTickedLevels(layout, "salvos", [], FOUR).salvos.tickedLevels,
    ).toEqual([]);
  });

  it("keeps the fold of each part apart", () => {
    const layout = withLevelsOpen(DEFAULT_MATRIX_LAYOUT, "salvos", false);
    expect(layout).toEqual({
      routes: { levelsOpen: null, tickedLevels: null },
      salvos: { levelsOpen: false, tickedLevels: null },
    });
    expect(withLevelsOpen(layout, "salvos", false)).toBe(layout);
  });

  it("accepts a save of both parts and exactly these fields", () => {
    const sent = {
      routes: { levelsOpen: false, tickedLevels: [3, 1] },
      salvos: { levelsOpen: null, tickedLevels: null },
    };
    expect(matrixLayoutJson(MatrixLayoutInputSchema.parse(sent))).toEqual({
      routes: { levelsOpen: false, tickedLevels: [1, 3] },
      salvos: { levelsOpen: null, tickedLevels: null },
    });
    expect(() =>
      MatrixLayoutInputSchema.parse({ routes: sent.routes }),
    ).toThrow();
    expect(() =>
      MatrixLayoutInputSchema.parse({ ...sent, extra: true }),
    ).toThrow();
    expect(() =>
      MatrixLayoutInputSchema.parse({
        ...sent,
        routes: { levelsOpen: "no", tickedLevels: null },
      }),
    ).toThrow();
    expect(() =>
      MatrixLayoutInputSchema.parse({
        ...sent,
        routes: { levelsOpen: true, tickedLevels: [0] },
      }),
    ).toThrow();
  });
});
