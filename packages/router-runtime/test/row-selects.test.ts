// Owner decision 22 ("Yes, names too"): on Routes and Salvos a press on a destination's name or
// row number is that press on the row's first drawn source cell, for the selection only. The page
// says so with Hubble's data-hubble-row-selects mark naming that column; Hubble does the rest. The
// Matrix has no select-then-pick, so its names and numbers carry no mark.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { DEFAULT_DESTINATIONS_LAYOUT } from "../src/destinations-layout.js";
import { RoutesSheet } from "../src/frontend/RoutesSheet.js";
import { SalvoSheet, type SalvoSheetMode } from "../src/frontend/SalvoSheet.js";
import type { RouterState } from "../src/frontend/router-state.js";
import {
  ALL_LEVELS_COLUMN_ID,
  type RoutesSheetColumn,
} from "../src/frontend/routes-sheet-model.js";
import type { Salvo } from "../src/salvos.js";

const MARK = "data-hubble-row-selects";

// The sheets read Hubble's published row height while they render; there is no page here, so the
// test hands them an empty style (they then use their own default).
beforeAll(() => {
  vi.stubGlobal("document", { documentElement: {} });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
});
afterAll(() => {
  vi.unstubAllGlobals();
});
const noop = (): void => undefined;
const zoomSlot = { current: null };

/** A one-level router's Source, or All and a column for each level. */
function columns(levels: number): readonly RoutesSheetColumn[] {
  const perLevel = Array.from({ length: levels }, (_, index) => ({
    id: `level:${String(index + 1)}`,
    label: levels === 1 ? "Source" : `L${String(index + 1)}`,
    levels: [index + 1],
  }));
  return levels === 1
    ? perLevel
    : [
        {
          id: ALL_LEVELS_COLUMN_ID,
          label: "All",
          levels: perLevel.map(({ levels: [level] }) => level!),
        },
        ...perLevel,
      ];
}

const destinations = [1, 2, 3].map((address) => ({
  address,
  label: `Dest ${String(address)}`,
}));

/** Each body row's number and name: their tag, role and mark, as drawn. */
function headings(markup: string): { number: string; name: string }[] {
  const body = markup.slice(markup.indexOf("<tbody>"));
  return [...body.matchAll(/<tr role="row"[^>]*>(.*?)<\/tr>/gu)].map(
    ([, row]) => {
      const cells = [...row!.matchAll(/<(t[hd])([^>]*)>/gu)];
      const describe = (cell: RegExpMatchArray | undefined) => {
        const attributes = cell?.[2] ?? "";
        const mark = new RegExp(`${MARK}="([^"]*)"`, "u").exec(attributes)?.[1];
        const role = /role="([^"]*)"/u.exec(attributes)?.[1];
        return `${cell?.[1] ?? "none"} ${role ?? ""} ${mark ?? "(no mark)"}`;
      };
      return { number: describe(cells[0]), name: describe(cells[1]) };
    },
  );
}

function routes(levels: number, sourcesFolded = false): string {
  return renderToStaticMarkup(
    createElement(RoutesSheet, {
      state: { destinations: new Map() } as unknown as RouterState,
      columns: columns(levels),
      layout: { ...DEFAULT_DESTINATIONS_LAYOUT, sourcesFolded },
      onLayoutChange: noop,
      destinationCount: destinations.length,
      automaticTake: false,
      rows: destinations,
      search: null,
      labels: new Map(),
      choices: [],
      editable: true,
      unassignedRoutable: false,
      overlay: () => undefined,
      overlayRevision: "",
      onEdit: noop,
      onError: noop,
      onRefusal: noop,
      refused: null,
      zoomSlot,
    }),
  );
}

function salvos(
  levels: number,
  mode: SalvoSheetMode,
  sourcesFolded = false,
): string {
  const salvo: Salvo = {
    id: "00000000-0000-4000-8000-000000000001",
    name: "Probe",
    rows: [
      {
        id: "00000000-0000-4000-8000-000000000002",
        destination: 2,
        routes: [{ level: 1, source: 3 }],
      },
      {
        id: "00000000-0000-4000-8000-000000000003",
        destination: null,
        routes: [],
      },
    ],
  } as Salvo;
  return renderToStaticMarkup(
    createElement(SalvoSheet, {
      columns: columns(levels),
      layout: { ...DEFAULT_DESTINATIONS_LAYOUT, sourcesFolded },
      onLayoutChange: noop,
      destinations,
      edit: () => ({ applied: true as const }),
      mode,
      onError: noop,
      onRefusal: noop,
      salvo,
      search: null,
      sourceLabels: new Map(),
      sources: [],
      live: () => undefined,
      liveRevision: 0,
      locked: new Set<number>(),
      failures: new Map(),
      compact: false,
      zoomSlot,
    }),
  );
}

describe("a destination's name and row number stand for its first drawn source cell", () => {
  it("on Routes, a one-level router's Source column", () => {
    expect(headings(routes(1))).toEqual(
      destinations.map(() => ({
        number: "th rowheader level:1",
        name: "td rowheader level:1",
      })),
    );
  });

  it("on Routes, All on a router with levels, open or with Sources folded", () => {
    for (const folded of [false, true])
      expect(headings(routes(3, folded)), String(folded)).toEqual(
        destinations.map(() => ({
          number: "th rowheader all",
          name: "td rowheader all",
        })),
      );
  });

  it("on Salvos > All, the first In salvo column, on the name and the number", () => {
    expect(headings(salvos(1, "all"))).toEqual(
      destinations.map(() => ({
        number: "th rowheader level:1",
        name: "td rowheader level:1",
      })),
    );
    expect(headings(salvos(3, "all", true))).toEqual(
      destinations.map(() => ({
        number: "th rowheader all",
        name: "td rowheader all",
      })),
    );
  });

  it("In salvo, the number only: the name is a cell of the sheet, typed like a source", () => {
    expect(headings(salvos(3, "salvo"))).toEqual([
      { number: "th rowheader all", name: "td gridcell (no mark)" },
      { number: "th rowheader all", name: "td gridcell (no mark)" },
    ]);
  });
});

describe("the Matrix", () => {
  it("marks no name or number: it has no select-then-pick", async () => {
    const { readFile } = await import("node:fs/promises");
    const source = await readFile(
      new URL("../src/frontend/MatrixView.tsx", import.meta.url),
      "utf8",
    );
    expect(source).not.toContain(MARK);
    expect(source).not.toContain("rowSelects");
  });
});
