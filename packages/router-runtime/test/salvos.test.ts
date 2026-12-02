import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  applySalvoEdits,
  findSalvo,
  levelRangeLabel,
  nextSalvoName,
  readSalvoDocument,
  salvoIsOnRouter,
  salvoMappings,
  salvoRouterMatch,
  salvoSummary,
  SalvoEditError,
  type SalvoDocument,
} from "../src/salvos.js";
import { recallSalvo, takeChunks } from "../src/salvo-recall.js";

const id = () => randomUUID();
const CONNECTION = randomUUID();
const ALL = Array.from({ length: 17 }, (_, index) => index + 1);

function opening(): { document: SalvoDocument; salvoId: string } {
  const salvoId = id();
  const document = applySalvoEdits(readSalvoDocument({ salvos: [] }), [
    { type: "add-salvo", salvoId, name: "Opening" },
    {
      type: "set-sources",
      salvoId,
      changes: [
        { target: { destination: 11, newRowId: id() }, levels: ALL, source: 21 },
        { target: { destination: 19, newRowId: id() }, levels: [1], source: 25 },
        {
          target: { destination: 19, newRowId: id() },
          levels: ALL.slice(1),
          source: 35,
        },
      ],
    },
  ]);
  return { document, salvoId };
}

describe("salvo edits", () => {
  it("adds destinations with their sources per level, and mixed levels on one destination", () => {
    const { document } = opening();
    const salvo = document.salvos[0]!;
    expect(salvo.rows.map((row) => row.destination)).toEqual([11, 19]);
    expect(salvoMappings(salvo)).toEqual([
      { destination: 11, source: 21, levels: ALL },
      { destination: 19, source: 25, levels: [1] },
      { destination: 19, source: 35, levels: ALL.slice(1) },
    ]);
    expect(salvoSummary(salvo)).toBe("2 DST · L1–17");
  });

  it("sets up empty rows to fill later, then fills the first empty one by destination", () => {
    const { document, salvoId } = opening();
    const rowIds = [id(), id(), id()];
    const grown = applySalvoEdits(document, [
      { type: "set-row-count", salvoId, count: 5, rowIds },
    ]);
    expect(grown.salvos[0]!.rows.map((row) => row.destination)).toEqual([
      11, 19, null, null, null,
    ]);
    const filled = applySalvoEdits(grown, [
      {
        type: "set-sources",
        salvoId,
        changes: [
          { target: { destination: 40, newRowId: id() }, levels: [1], source: 3 },
        ],
      },
    ]);
    // The first empty row takes the destination; nothing is added past the five rows.
    expect(filled.salvos[0]!.rows.map((row) => row.destination)).toEqual([
      11, 19, 40, null, null,
    ]);
    expect(filled.salvos[0]!.rows[2]!.id).toBe(rowIds[0]);
  });

  it("shrinking takes rows off the end, and restoring puts them back where they were", () => {
    const { document, salvoId } = opening();
    const removed = document.salvos[0]!.rows.slice(1);
    const shrunk = applySalvoEdits(document, [
      { type: "set-row-count", salvoId, count: 1, rowIds: [] },
    ]);
    expect(shrunk.salvos[0]!.rows.map((row) => row.destination)).toEqual([11]);
    const restored = applySalvoEdits(shrunk, [
      { type: "restore-rows", salvoId, rows: removed, index: 1 },
    ]);
    expect(restored).toEqual(document);
  });

  it("a typed destination already in the salvo is refused with words for the operator", () => {
    const { document, salvoId } = opening();
    const row = document.salvos[0]!.rows[0]!;
    expect(() =>
      applySalvoEdits(document, [
        { type: "set-destination", salvoId, rowId: row.id, destination: 19 },
      ]),
    ).toThrow(new SalvoEditError("Destination 19 is already in Opening"));
  });

  it("clearing a destination the salvo lacks adds nothing; Delete leaves the row", () => {
    const { document, salvoId } = opening();
    const cleared = applySalvoEdits(document, [
      {
        type: "set-sources",
        salvoId,
        changes: [
          { target: { destination: 99, newRowId: id() }, levels: ALL, source: null },
          { target: { destination: 11, newRowId: id() }, levels: ALL, source: null },
        ],
      },
    ]);
    expect(cleared.salvos[0]!.rows.map((row) => [row.destination, row.routes.length])).toEqual([
      [11, 0],
      [19, 17],
    ]);
    expect(salvoSummary(cleared.salvos[0]!)).toBe("1 DST · L1–17");
  });

  it("names are unique, and a deleted salvo comes back in its place", () => {
    const { document, salvoId } = opening();
    expect(() =>
      applySalvoEdits(document, [
        { type: "add-salvo", salvoId: id(), name: " opening " },
      ]),
    ).toThrow("A salvo is already called opening");
    expect(nextSalvoName(document.salvos)).toBe("Salvo 1");
    const salvo = document.salvos[0]!;
    const deleted = applySalvoEdits(document, [{ type: "delete-salvo", salvoId }]);
    expect(deleted.salvos).toEqual([]);
    expect(
      applySalvoEdits(deleted, [{ type: "restore-salvo", salvo, index: 0 }]),
    ).toEqual(document);
  });

  it("finds a salvo by its identity or by a typed name", () => {
    const { document, salvoId } = opening();
    expect(findSalvo(document.salvos, salvoId)?.name).toBe("Opening");
    expect(findSalvo(document.salvos, "  OPENING ")?.id).toBe(salvoId);
    expect(findSalvo(document.salvos, "Break")).toBeUndefined();
  });

  it("an unreadable saved document reads as no salvos instead of failing", () => {
    expect(readSalvoDocument({ salvos: "nope" })).toEqual({ salvos: [] });
    expect(readSalvoDocument(null)).toEqual({ salvos: [] });
  });

  it("says how much of a salvo the router has", () => {
    const { document } = opening();
    const salvo = document.salvos[0]!;
    const routes = new Map<string, number>();
    const current = (destination: number, level: number) =>
      routes.get(`${destination}:${level}`) ?? null;
    expect(salvoRouterMatch(salvo, current)).toEqual({ total: 2, onRouter: 0 });
    for (const level of ALL) routes.set(`11:${level}`, 21);
    expect(salvoRouterMatch(salvo, current)).toEqual({ total: 2, onRouter: 1 });
    routes.set("19:1", 25);
    for (const level of ALL.slice(1)) routes.set(`19:${level}`, 35);
    expect(salvoIsOnRouter(salvoRouterMatch(salvo, current))).toBe(true);
  });

  it("writes level ranges the way the operator reads them", () => {
    expect(levelRangeLabel([1, 2, 3, 4, 9])).toBe("L1–4, L9");
    expect(levelRangeLabel([3])).toBe("L3");
  });
});

describe("salvo recall", () => {
  function fakeRouter(routes: Map<number, Map<number, number>>) {
    const version = { generation: randomUUID(), revision: 4 };
    return {
      version,
      queryRouteDestinations: vi.fn((_connection: string, request: { afterAddress: number | null }) => {
        const address = (request.afterAddress ?? 0) + 1;
        return {
          version,
          labelRevision: 1,
          totalCount: 200,
          nextAfterAddress: null,
          entries: [
            {
              address,
              label: null,
              routes: [...(routes.get(address) ?? new Map())].map(([level, source]) => ({
                level,
                source,
              })),
            },
          ],
        };
      }),
      routeCrosspoints: vi.fn(),
    };
  }

  it("sends the whole salvo as one Take, each route saying what it replaces", async () => {
    const { document } = opening();
    const routes = new Map([[11, new Map([[1, 24], [2, 24]])]]);
    const router = fakeRouter(routes);
    router.routeCrosspoints.mockImplementation(async (request) => ({
      status: "acknowledged",
      operationId: request.operationId,
      outcomes: request.mappings.flatMap((mapping: { mappingId: string; source: number; destination: number; levels: number[] }) =>
        mapping.levels.map((level) => ({
          mappingId: mapping.mappingId,
          source: mapping.source,
          destination: mapping.destination,
          level,
          outcome: "acknowledged",
        })),
      ),
    }));
    await recallSalvo(router as never, CONNECTION, document.salvos[0]!);
    expect(router.routeCrosspoints).toHaveBeenCalledOnce();
    const request = router.routeCrosspoints.mock.calls[0]![0];
    expect(request.version).toEqual(router.version);
    expect(
      request.mappings.map((mapping: { destination: number; source: number; levels: number[]; expected: unknown[] }) => [
        mapping.destination,
        mapping.source,
        mapping.levels.length,
        mapping.expected.slice(0, 3),
      ]),
    ).toEqual([
      [11, 21, 17, [{ level: 1, source: 24 }, { level: 2, source: 24 }, { level: 3, source: null }]],
      [19, 25, 1, [{ level: 1, source: null }]],
      [19, 35, 16, [{ level: 2, source: null }, { level: 3, source: null }, { level: 4, source: null }]],
    ]);
  });

  it("reads again and sends once more when a route changed in between, then says why it stopped", async () => {
    const { document } = opening();
    const router = fakeRouter(new Map());
    router.routeCrosspoints.mockImplementation(async (request) => ({
      status: "rejected",
      operationId: request.operationId,
      code: "target_conflict",
    }));
    await expect(
      recallSalvo(router as never, CONNECTION, document.salvos[0]!),
    ).rejects.toThrow("Opening wasn't recalled: routes changed while it was sent; try again");
    expect(router.routeCrosspoints).toHaveBeenCalledTimes(2);
  });

  it("names the destinations a partial recall missed", async () => {
    const { document } = opening();
    const router = fakeRouter(new Map());
    router.routeCrosspoints.mockImplementation(async (request) => ({
      status: "partial",
      operationId: request.operationId,
      outcomes: [
        { mappingId: request.mappings[0].mappingId, source: 21, destination: 11, level: 1, outcome: "acknowledged" },
        { mappingId: request.mappings[1].mappingId, source: 25, destination: 19, level: 1, outcome: "timeout" },
      ],
    }));
    await expect(
      recallSalvo(router as never, CONNECTION, document.salvos[0]!),
    ).rejects.toThrow(
      "Opening was only partly recalled: destination 19 failed because the router didn't answer in time",
    );
  });

  it("an empty salvo sends nothing", async () => {
    const router = fakeRouter(new Map());
    await expect(
      recallSalvo(router as never, CONNECTION, { id: id(), name: "Break", rows: [] }),
    ).rejects.toThrow("Break has no routes to recall");
    expect(router.routeCrosspoints).not.toHaveBeenCalled();
  });

  it("splits a salvo past one Take's limits into several", () => {
    const mappings = Array.from({ length: 300 }, (_, index) => ({
      destination: index + 1,
      source: 1,
      levels: ALL,
    }));
    const chunks = takeChunks(mappings);
    expect(chunks.map((chunk) => chunk.length)).toEqual([240, 60]);
    expect(chunks.flat()).toEqual(mappings);
  });
});
