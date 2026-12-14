// The owner's rule (Dec 14 2026): a value the page or the workspace would not take stays where it
// was typed, red with its reason, and raises no toast; only something asked for that did not
// happen, and that shows nowhere else, raises Hubble's failure card. Rows RTR-01 to RTR-36 of the
// error toast review.
import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { groupNameProblem } from "../src/frontend/button-matrix-settings.js";
import { SalvoModel } from "../src/frontend/salvo-client.js";
import {
  refusedCell,
  sheetRefusal,
  withoutFullStop,
} from "../src/frontend/sheet-refusal.js";
import type { PageBridge } from "../src/frontend/page-client.js";
import type { SalvoDocument } from "../src/salvos.js";

describe("a group's name (RTR-07, RTR-08)", () => {
  const others = [{ name: "Stage Left" }];
  it("is checked under its box before it is saved", () => {
    expect(groupNameProblem("", others)).toBe("A group needs a name");
    expect(groupNameProblem("   ", others)).toBe("A group needs a name");
    expect(groupNameProblem("stage left", others)).toBe(
      "Another group is already called stage left",
    );
    expect(groupNameProblem("x".repeat(65), others)).toBe(
      "A group name is 64 characters at most",
    );
    expect(groupNameProblem("Two\nlines", others)).toBe("A group name is one line");
    expect(groupNameProblem(" Stage Right ", others)).toBeNull();
  });
});

describe("a sheet gesture the page did not take (RTR-23 to RTR-29, RTR-31)", () => {
  it("keeps what was typed in each of its cells, with the reason and no full stop", () => {
    const refusal = sheetRefusal(
      "Those values aren't sources on this router, so nothing was staged.",
      {
        source: "paste",
        edits: [
          { rowId: "3", columnId: "level:1", value: "999" },
          { rowId: "4", columnId: "level:1", value: "abc" },
        ],
      },
    );
    expect(refusal.reason).toBe(
      "Those values aren't sources on this router, so nothing was staged",
    );
    expect(refusedCell(refusal, "3", "level:1")).toEqual({
      value: "999",
      invalid: refusal.reason,
    });
    expect(refusedCell(refusal, "4", "level:1")?.value).toBe("abc");
    expect(refusedCell(refusal, "5", "level:1")).toBeNull();
    expect(refusedCell(null, "3", "level:1")).toBeNull();
  });

  it("keeps a refused Delete's cell as it was, marked", () => {
    const refusal = sheetRefusal("Routes are still being sent.", {
      source: "clear",
      edits: [{ rowId: "1", columnId: "all", value: "" }],
    });
    expect(refusedCell(refusal, "1", "all")).toEqual({ invalid: refusal.reason });
  });

  it("keeps the full stop between two sentences", () => {
    expect(
      withoutFullStop("Paste and fill don't send routes. Type in a cell to pick a source."),
    ).toBe("Paste and fill don't send routes. Type in a cell to pick a source");
  });
});

describe("a salvo edit (RTR-13 to RTR-17)", () => {
  const salvo = (name: string) => ({ id: randomUUID(), name, rows: [] });
  function open(document: SalvoDocument) {
    const failures: string[] = [];
    const bridge = {
      call: vi.fn(async (command: string) => {
        if (command === "salvos") return { revision: "1", value: document };
        return new Promise(() => {});
      }),
    } as unknown as PageBridge;
    return { model: new SalvoModel(bridge, (message) => failures.push(message)), failures };
  }

  it("gives back a refused value's reason and raises no card", async () => {
    const first = salvo("Show open");
    const second = salvo("Break");
    const { model, failures } = open({ salvos: [first, second] } as SalvoDocument);
    await model.load();
    expect(
      model.apply([{ type: "rename-salvo", salvoId: second.id, name: "show open" }]),
    ).toEqual({ applied: false, refused: "A salvo is already called show open" });
    expect(failures).toEqual([]);
    expect(model.view().document.salvos[1]?.name).toBe("Break");
  });

  it("raises the card for a salvo another window deleted", async () => {
    const { model, failures } = open({ salvos: [] } as unknown as SalvoDocument);
    await model.load();
    expect(
      model.apply([{ type: "rename-salvo", salvoId: randomUUID(), name: "Gone" }]),
    ).toEqual({ applied: false, refused: null });
    expect(failures).toEqual(["That salvo is gone"]);
  });

  it("names the salvo when its rows couldn't be added", async () => {
    const target = salvo("Show open");
    const { model, failures } = open({ salvos: [target] } as SalvoDocument);
    await model.load();
    model.apply([{ type: "set-row-count", salvoId: target.id, count: 2, rowIds: [] }]);
    expect(failures).toEqual(["Rows weren't added to Show open: Try again."]);
  });
});
