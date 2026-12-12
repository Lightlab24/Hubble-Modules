import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  applySalvoEdits,
  readSalvoDocument,
  type Salvo,
} from "../src/salvos.js";
import { sendSalvo } from "../src/salvo-recall.js";
import {
  lockedDestinations,
  recallFromPage,
  routerOwnSalvos,
} from "../src/salvo-page.js";
import {
  duplicateSalvoEdit,
  onRecall,
  onRecallWords,
  recallFailureCells,
  recallLine,
  salvoLevelName,
  salvoMatrixEdits,
  salvoRecallCount,
  salvoRouteTable,
  salvoRoutesWords,
  setFromOnAirEdits,
} from "../src/frontend/salvo-model.js";

const id = () => randomUUID();
const CONNECTION = randomUUID();

/** Show open: DST 1 on CAM 3 (L1–2), DST 2 on PGM 7 (L1), DST 3 on CAM 3 (L1) and VTR 13 (L2). */
function showOpen(): Salvo {
  const salvoId = id();
  const document = applySalvoEdits(readSalvoDocument({ salvos: [] }), [
    { type: "add-salvo", salvoId, name: "Show open" },
    {
      type: "set-sources",
      salvoId,
      changes: [
        { target: { destination: 1, newRowId: id() }, levels: [1, 2], source: 3 },
        { target: { destination: 2, newRowId: id() }, levels: [1], source: 7 },
        { target: { destination: 3, newRowId: id() }, levels: [1], source: 3 },
        { target: { destination: 3, newRowId: id() }, levels: [2], source: 13 },
      ],
    },
  ]);
  return document.salvos[0]!;
}

/** On air now: DST 1 on 1, DST 2 on 7, DST 3 on 3 and 13. */
const ON_AIR: Readonly<Record<number, Readonly<Record<number, number>>>> = {
  1: { 1: 1, 2: 1 },
  2: { 1: 7, 2: 7 },
  3: { 1: 3, 2: 13 },
};
const onAir = (destination: number, level: number): number | null =>
  ON_AIR[destination]?.[level] ?? null;

describe("what Recall changes", () => {
  it("says Changes, No change, or Locked on the router for each destination of the salvo", () => {
    const salvo = showOpen();
    const none = new Set<number>();
    expect(salvo.rows.map((row) => onRecall(row, onAir, none))).toEqual([
      "changes",
      "no-change",
      "no-change",
    ]);
    // A destination the router has locked stays as it is.
    expect(onRecall(salvo.rows[0], onAir, new Set([1]))).toBe("locked");
    expect(onRecall(undefined, onAir, none)).toBeNull();
    expect(onRecallWords("locked", "PGM")).toBe("Locked on the router · stays PGM");
    expect(onRecallWords("changes", null)).toBe("Changes");
    expect(onRecallWords("no-change", null)).toBe("No change");
  });

  it("counts the changes for the last line and names the router first", () => {
    const salvo = showOpen();
    const count = salvoRecallCount(salvo, onAir, new Set([2]));
    expect(count).toEqual({ total: 3, changes: 1, locked: 1 });
    expect(recallLine({ routerName: "Truck A", salvoName: salvo.name, count })).toBe(
      "Truck A · Show open changes 1 of 3 destinations · 1 locked",
    );
    expect(
      recallLine({
        routerName: "Truck A",
        salvoName: salvo.name,
        count: { total: 3, changes: 0, locked: 0 },
      }),
    ).toBe("Truck A · Show open is on the router now");
    expect(
      recallLine({ routerName: null, salvoName: "Break", count: { total: 0, changes: 0, locked: 0 } }),
    ).toBe("Break has no routes yet");
    expect(salvoRoutesWords(salvo)).toBe("3 routes");
  });

  it("prints level headings as L<n> until the join brings the level names", () => {
    expect(salvoLevelName(3)).toBe("L3");
  });
});

describe("editing a salvo", () => {
  it("a Matrix press puts a source in on the ticked levels, and a second press takes it out", () => {
    const salvo = showOpen();
    const add = salvoMatrixEdits({ salvo, destination: 4, source: 9, levels: [1, 2], newRowId: id() });
    const added = applySalvoEdits({ salvos: [salvo] }, add).salvos[0]!;
    expect(salvoRouteTable(added).get(4)?.get(2)).toBe(9);
    // Pressed again: the destination held nothing else, so it leaves the salvo.
    const back = salvoMatrixEdits({ salvo: added, destination: 4, source: 9, levels: [1, 2], newRowId: id() });
    expect(back).toEqual([{ type: "remove-destination", salvoId: salvo.id, destination: 4 }]);
    // On one ticked level of a destination that holds another, only that level comes out.
    const one = salvoMatrixEdits({ salvo, destination: 3, source: 13, levels: [2], newRowId: id() });
    const after = applySalvoEdits({ salvos: [salvo] }, one).salvos[0]!;
    expect(after.rows.find(({ destination }) => destination === 3)?.routes).toEqual([
      { level: 1, source: 3 },
    ]);
    expect(salvoMatrixEdits({ salvo, destination: 3, source: 13, levels: [], newRowId: id() })).toEqual([]);
  });

  it("Set from on air takes what is on air on every level the salvo holds, and Undo puts it back", () => {
    const salvo = showOpen();
    const change = setFromOnAirEdits(salvo, onAir);
    expect(change.destinations).toBe(1);
    const set = applySalvoEdits({ salvos: [salvo] }, change.edits).salvos[0]!;
    expect(set.rows[0]!.routes).toEqual([
      { level: 1, source: 1 },
      { level: 2, source: 1 },
    ]);
    expect(applySalvoEdits({ salvos: [set] }, change.undo).salvos[0]).toEqual(salvo);
    // Nothing known on air: left as it is.
    expect(setFromOnAirEdits(salvo, () => null).edits).toEqual([]);
  });

  it("Duplicate puts a copy with new identities straight after the salvo", () => {
    const salvo = showOpen();
    const other: Salvo = { id: id(), name: "Show open copy", rows: [] };
    const copy = duplicateSalvoEdit([salvo, other], salvo, id);
    expect(copy.salvo.name).toBe("Show open copy 2");
    expect(copy.index).toBe(1);
    expect(copy.salvo.rows.map(({ destination, routes }) => ({ destination, routes }))).toEqual(
      salvo.rows.map(({ destination, routes }) => ({ destination, routes })),
    );
    expect(copy.salvo.rows.some(({ id: rowId }) => salvo.rows.some((row) => row.id === rowId))).toBe(false);
    const long = { ...salvo, name: "x".repeat(64) };
    expect(duplicateSalvoEdit([long], long, id).salvo.name).toHaveLength(64);
    const saved = applySalvoEdits({ salvos: [salvo, other] }, [copy]);
    expect(saved.salvos.map(({ name }) => name)).toEqual(["Show open", "Show open copy 2", "Show open copy"]);
  });
});

describe("Recall", () => {
  function fakeRouter(result: (request: { mappings: { mappingId: string; source: number; destination: number; levels: number[] }[] }) => unknown) {
    const version = { generation: randomUUID(), revision: 1 };
    return {
      queryRouteDestinations: vi.fn((_connection: string, request: { afterAddress: number | null }) => ({
        version,
        labelRevision: 1,
        totalCount: 40,
        nextAfterAddress: null,
        entries: [{ address: (request.afterAddress ?? 0) + 1, label: null, routes: [] }],
      })),
      routeCrosspoints: vi.fn(async (request: never) => result(request)),
    };
  }

  it("comes back route by route, so a failed route shows in its own cells", async () => {
    const router = fakeRouter((request) => ({
      status: "partial",
      operationId: randomUUID(),
      outcomes: request.mappings.flatMap((mapping) =>
        mapping.levels.map((level) => ({
          mappingId: mapping.mappingId,
          source: mapping.source,
          destination: mapping.destination,
          level,
          outcome: mapping.destination === 3 && level === 2 ? "nak" : "acknowledged",
        })),
      ),
    }));
    const report = await sendSalvo(router as never, CONNECTION, showOpen());
    expect(report.failed).toEqual([
      { destination: 3, source: 13, levels: [2], reason: "the router refused it" },
    ]);
    expect(report.message).toBe(
      "Show open was only partly recalled: destination 3 failed because the router refused it",
    );
    expect(recallFailureCells(report.failed).get("3:2")).toEqual({
      source: 13,
      reason: "The router refused it",
    });
  });

  it("leaves a destination the router has locked, and says so", async () => {
    const router = fakeRouter((request) => ({
      status: "acknowledged",
      operationId: randomUUID(),
      outcomes: request.mappings.flatMap((mapping) =>
        mapping.levels.map((level) => ({ ...mapping, level, outcome: "acknowledged" })),
      ),
    }));
    const report = await sendSalvo(router as never, CONNECTION, showOpen(), { skip: new Set([1]) });
    expect(report).toEqual({ failed: [], skipped: [1], message: null });
    const sent = router.routeCrosspoints.mock.calls[0]![0] as { mappings: { destination: number }[] };
    expect(sent.mappings.map(({ destination }) => destination)).not.toContain(1);
  });

  it("a connection that is away fails every route with its reason, and throws nothing", async () => {
    const router = fakeRouter(() => {
      throw new Error("Router connection unavailable");
    });
    const report = await sendSalvo(router as never, CONNECTION, showOpen());
    expect(report.failed.map(({ destination }) => destination)).toEqual([1, 2, 3, 3]);
    expect(report.message).toBe("Show open wasn't recalled: Router connection unavailable");
  });
});

describe("the router's own salvos", () => {
  it("are KUMO's 1 to 8 by the router's names, Quartz's 1 to 32, and none on Videohub or Ultrix", () => {
    const kumo = routerOwnSalvos("aja-kumo", {
      salvoCatalog: [{ address: 3, name: "LUNCH" }, { address: 1, name: " " }],
    } as never);
    expect(kumo?.label).toBe("AJA salvos 1–8");
    expect(kumo?.salvos.slice(0, 3)).toEqual([
      { number: 1, name: "Salvo 1" },
      { number: 2, name: "Salvo 2" },
      { number: 3, name: "LUNCH" },
    ]);
    expect(kumo?.salvos).toHaveLength(8);
    expect(routerOwnSalvos("evertz-quartz", undefined)?.salvos).toHaveLength(32);
    expect(routerOwnSalvos("blackmagic-videohub", undefined)).toBeNull();
    expect(routerOwnSalvos("ross-ultrix-ogp", undefined)).toBeNull();
  });

  it("Recall runs the router's own recall; a refusal comes back as words, not a throw", async () => {
    const recall = vi.fn(async () => undefined);
    const manager = {
      snapshots: () => [{ definition: { connectionId: CONNECTION }, salvoCatalog: [] }],
      recallSalvo: recall,
      queryRouteDestinations: vi.fn(),
      routeCrosspoints: vi.fn(),
    };
    const store = { state: () => ({ revision: null, value: { salvos: [] } }) };
    await expect(
      recallFromPage({ manager: manager as never, connectionId: CONNECTION, type: "aja-kumo", store, value: { routerSalvo: 3 } }),
    ).resolves.toEqual({ failed: [], skipped: [], message: null });
    expect(recall).toHaveBeenCalledWith(CONNECTION, 3, undefined);
    recall.mockRejectedValueOnce(new Error("AJA KUMO salvo recall was not acknowledged"));
    await expect(
      recallFromPage({ manager: manager as never, connectionId: CONNECTION, type: "aja-kumo", store, value: { routerSalvo: 3 } }),
    ).resolves.toMatchObject({ message: "Salvo 3 wasn't recalled: AJA KUMO salvo recall was not acknowledged" });
    // A number the router doesn't keep, or a router that keeps none, is refused.
    await expect(
      recallFromPage({ manager: manager as never, connectionId: CONNECTION, type: "aja-kumo", store, value: { routerSalvo: 9 } }),
    ).rejects.toThrow("That salvo isn't on this router");
    await expect(
      recallFromPage({ manager: manager as never, connectionId: CONNECTION, type: "blackmagic-videohub", store, value: { routerSalvo: 1 } }),
    ).rejects.toThrow("That salvo isn't on this router");
  });

  it("reads the router's locked destinations from its snapshot", () => {
    expect([...lockedDestinations({ destinationLocks: [{ destination: 12, owner: 3 }] } as never)]).toEqual([12]);
    expect([...lockedDestinations(undefined)]).toEqual([]);
  });
});
