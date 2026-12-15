import { describe, expect, it } from "vitest";
import {
  addLane,
  allLanes,
  applyMutation,
  defaultDocument,
  foldLane,
  inverse,
  laneRows,
  lanesMatch,
  lanesOf,
  matchLanes,
  moveLane,
  moveLaneBefore,
  moveRowInLane,
  moveRowsToLane,
  moveRowsToSheet,
  removeLane,
  renameLane,
  setDeviceCount,
  validateDocument,
  type DeviceRow,
  type PingDocument,
} from "../src/model.js";

const device = (id: string, extra: Partial<DeviceRow> = {}): DeviceRow => ({ id, values: { name: id, enabled: "TRUE", host: "", over: "", lost: "" }, ...extra });
const start = (): PingDocument => ({ ...defaultDocument(), devices: [device("a"), device("b"), device("c")] });
const names = (document: PingDocument, laneId: string) => laneRows(document, laneId).map((row) => row.id);

describe("lanes", () => {
  it("a list from before lanes is one lane, Devices, holding every device on the sheet", () => {
    const document = start();
    const lanes = lanesOf(document, "devices");
    expect(lanes.map((lane) => lane.name)).toEqual(["Devices"]);
    expect(names(document, lanes[0]!.id)).toEqual(["a", "b", "c"]);
    expect(document.lanes).toBeUndefined();
  });

  it("a new lane goes after the others, empty, and the devices stay in the first", () => {
    const document = applyMutation(start(), addLane(start(), "cams", "devices", "Cameras"));
    expect(lanesOf(document, "devices").map((lane) => lane.name)).toEqual(["Devices", "Cameras"]);
    expect(names(document, "cams")).toEqual([]);
    expect(names(document, lanesOf(document, "devices")[0]!.id)).toEqual(["a", "b", "c"]);
    expect(() => validateDocument(document)).not.toThrow();
  });

  it("devices move to a lane, within it, and back to the first lane of another sheet", () => {
    let document = applyMutation(start(), addLane(start(), "cams", "devices"));
    expect(lanesOf(document, "devices")[1]!.name).toBe("Lane 2");
    document = applyMutation(document, moveRowsToLane(document, ["a", "c"], "cams")!);
    expect(names(document, "cams")).toEqual(["a", "c"]);
    document = applyMutation(document, moveRowInLane(document, "c", -1)!);
    expect(names(document, "cams")).toEqual(["c", "a"]);
    expect(moveRowInLane(document, "c", -1)).toBeNull();
    document = { ...document, sheets: [{ id: "devices", name: "Devices" }, { id: "two", name: "Two" }] };
    document = applyMutation(document, moveRowsToSheet(document, ["a"], "two")!);
    expect(names(document, lanesOf(document, "two")[0]!.id)).toEqual(["a"]);
    expect(names(document, "cams")).toEqual(["c"]);
  });

  it("moving a lane to the front never moves a device that had no lane written down", () => {
    let document = applyMutation(start(), addLane(start(), "cams", "devices", "Cameras"));
    document = applyMutation(document, moveLane(document, "cams", -1)!);
    expect(lanesOf(document, "devices").map((lane) => lane.name)).toEqual(["Cameras", "Devices"]);
    expect(names(document, "cams")).toEqual([]);
    expect(names(document, lanesOf(document, "devices")[1]!.id)).toEqual(["a", "b", "c"]);
  });

  it("a dragged lane goes before the lane it was dropped on, or to the end of its sheet's lanes", () => {
    let document = applyMutation(start(), addLane(start(), "one", "devices", "One"));
    document = applyMutation(document, addLane(document, "two", "devices", "Two"));
    const first = lanesOf(document, "devices")[0]!.id;
    document = applyMutation(document, moveLaneBefore(document, "two", first)!);
    expect(lanesOf(document, "devices").map((lane) => lane.name)).toEqual(["Two", "Devices", "One"]);
    document = applyMutation(document, moveLaneBefore(document, "two", null)!);
    expect(lanesOf(document, "devices").map((lane) => lane.name)).toEqual(["Devices", "One", "Two"]);
    expect(moveLaneBefore(document, "two", null)).toBeNull();
    expect(names(document, first)).toEqual(["a", "b", "c"]);
  });

  it("a fold and the kept columns save with the lane, and Match all lanes copies the kept columns", () => {
    let document = applyMutation(start(), addLane(start(), "cams", "devices", "Cameras"));
    const first = lanesOf(document, "devices")[0]!.id;
    document = applyMutation(document, foldLane(document, first, true, ["now", "status", "name"])!);
    expect(lanesOf(document, "devices")[0]).toMatchObject({ collapsed: true, kept: ["status", "now"] });
    expect(lanesMatch(document)).toBe(false);
    document = applyMutation(document, matchLanes(document, first)!);
    expect(lanesOf(document, "devices")[1]!.kept).toEqual(["status", "now"]);
    expect(lanesOf(document, "devices")[1]!.collapsed).toBeUndefined();
    expect(lanesMatch(document)).toBe(true);
    expect(matchLanes(document, first)).toBeNull();
  });

  it("removing a lane takes its devices, and its inverse brings both back", () => {
    let document = applyMutation(start(), addLane(start(), "cams", "devices", "Cameras"));
    document = applyMutation(document, moveRowsToLane(document, ["b"], "cams")!);
    const { removed, ...change } = removeLane(document, "cams")!;
    expect(removed.map((row) => row.id)).toEqual(["b"]);
    const after = applyMutation(document, change);
    expect(after.devices.map((row) => row.id)).toEqual(["a", "c"]);
    expect(allLanes(after).map((lane) => lane.name)).toEqual(["Devices"]);
    const back = applyMutation(after, { ...inverse(document, change), strict: true });
    expect(names(back, "cams")).toEqual(["b"]);
    expect(removeLane(after, allLanes(after)[0]!.id)).toBeNull();
  });

  it("two windows that each add a lane both keep theirs, and a rename in one keeps the other's fold", () => {
    const base = start();
    const one = addLane(base, "one", "devices", "One");
    const two = addLane(base, "two", "devices", "Two");
    let document = applyMutation(applyMutation(base, one), two);
    expect(lanesOf(document, "devices").map((lane) => lane.name)).toEqual(["Devices", "One", "Two"]);
    const rename = renameLane(document, "one", "Cameras")!;
    const fold = foldLane(document, "one", true, ["status"])!;
    document = applyMutation(applyMutation(document, fold), rename);
    expect(lanesOf(document, "devices")[1]).toMatchObject({ name: "Cameras", collapsed: true });
  });

  it("the Devices box counts one lane when it is given one", () => {
    let document = applyMutation(start(), addLane(start(), "cams", "devices", "Cameras"));
    let next = 0;
    const { removed: _removed, ...grow } = setDeviceCount(document, 2, () => `new-${++next}`, "devices", "cams")!;
    document = applyMutation(document, grow);
    expect(names(document, "cams")).toEqual(["new-1", "new-2"]);
    expect(document.devices).toHaveLength(5);
  });

  it("refuses a lane it cannot read", () => {
    const document = start();
    expect(() => validateDocument({ ...document, lanes: [{ id: "x", name: " ", sheetId: "devices" }] })).toThrow(/name/u);
    expect(() => validateDocument({ ...document, lanes: [{ id: "x", name: "X", sheetId: "devices", kept: ["name"] }] })).toThrow(/columns/u);
  });
});
