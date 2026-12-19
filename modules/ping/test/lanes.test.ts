import { describe, expect, it } from "vitest";
import {
  addLane,
  allLanes,
  applyMutation,
  defaultDocument,
  foldLane,
  inverse,
  lanePaused,
  laneRows,
  lanesMatch,
  lanesOf,
  matchLanes,
  moveLane,
  moveLaneBefore,
  moveRowInLane,
  moveRowsToLane,
  moveRowsToSheet,
  addSheet,
  pausedLanes,
  pingAllLanes,
  removeLane,
  renameLane,
  rowPaused,
  setDeviceCount,
  setLanePaused,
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

  it("a lane's own Pinging switch saves with the lane, and a list from before 0.7.0 pings every lane", () => {
    let document = start();
    const first = lanesOf(document, "devices")[0]!.id;
    expect(lanePaused(document, first)).toBe(false);
    expect(document.devices.some((row) => rowPaused(document, row))).toBe(false);
    expect(setLanePaused(document, first, false)).toBeNull();
    document = applyMutation(document, setLanePaused(document, first, true)!);
    expect(lanesOf(document, "devices")[0]).toMatchObject({ id: first, name: "Devices", paused: true });
    expect(document.devices.every((row) => rowPaused(document, row))).toBe(true);
    // Saved as JSON and read again, as Hubble keeps the list.
    const reread = validateDocument(JSON.parse(JSON.stringify(document)));
    expect(reread.devices.every((row) => rowPaused(reread, row))).toBe(true);
    // On again is written as nothing, as before 0.7.0.
    document = applyMutation(document, setLanePaused(document, first, false)!);
    expect(lanesOf(document, "devices")[0]).not.toHaveProperty("paused");
    expect(() => validateDocument({ ...start(), lanes: [{ id: "x", name: "X", sheetId: "devices", paused: "yes" as never }] })).toThrow(/lane/u);
  });

  it("pausing one lane leaves the others pinging, and Undo switches it back on", () => {
    let document = applyMutation(start(), addLane(start(), "cams", "devices", "Cameras"));
    document = applyMutation(document, moveRowsToLane(document, ["b"], "cams")!);
    const pause = setLanePaused(document, "cams", true)!;
    const after = applyMutation(document, pause);
    expect(after.devices.filter((row) => rowPaused(after, row)).map((row) => row.id)).toEqual(["b"]);
    const back = applyMutation(after, { ...inverse(document, pause), strict: true });
    expect(lanePaused(back, "cams")).toBe(false);
    expect(back.devices.some((row) => rowPaused(back, row))).toBe(false);
  });

  it("Ping all lanes switches every paused lane back on, on every sheet, as one step that Undo takes back", () => {
    let document = applyMutation(start(), addLane(start(), "cams", "devices", "Cameras"));
    document = applyMutation(document, moveRowsToLane(document, ["b"], "cams")!);
    document = applyMutation(document, addSheet(document, "stage", "Stage"));
    document = applyMutation(document, addLane(document, "rio", "stage", "RIO"));
    expect(pingAllLanes(document)).toBeNull();
    const first = lanesOf(document, "devices")[0]!.id;
    for (const id of [first, "cams", "rio"]) document = applyMutation(document, setLanePaused(document, id, true)!);
    expect(pausedLanes(document).map((lane) => lane.id)).toEqual([first, "cams", "rio"]);
    const all = pingAllLanes(document)!;
    const after = applyMutation(document, all);
    expect(pausedLanes(after)).toEqual([]);
    expect(after.devices.some((row) => rowPaused(after, row))).toBe(false);
    // Only the switches change: every lane keeps its name, sheet and place, written as before 0.7.0.
    expect(allLanes(after)).toEqual(allLanes(document).map(({ paused: _paused, ...lane }) => lane));
    expect(pingAllLanes(after)).toBeNull();
    const back = applyMutation(after, { ...inverse(document, all), strict: true });
    expect(pausedLanes(back).map((lane) => lane.id)).toEqual([first, "cams", "rio"]);
  });

  it("a pause in one window and a rename or fold in another both stay", () => {
    const base = applyMutation(start(), addLane(start(), "cams", "devices", "Cameras"));
    const pause = setLanePaused(base, "cams", true)!;
    const rename = renameLane(base, "cams", "Cams")!;
    const fold = foldLane(base, "cams", true, ["status"])!;
    const clashes: string[] = [];
    const document = applyMutation(applyMutation(applyMutation(base, rename), fold), pause, clashes);
    expect(lanesOf(document, "devices")[1]).toMatchObject({ name: "Cams", collapsed: true, paused: true });
    expect(clashes).toEqual([]);
    // A rename made from a copy that had not heard of the pause keeps it.
    const late = applyMutation(document, renameLane(base, "cams", "Cameras A")!);
    expect(lanesOf(late, "devices")[1]).toMatchObject({ name: "Cameras A", paused: true });
  });

  it("refuses a lane it cannot read", () => {
    const document = start();
    expect(() => validateDocument({ ...document, lanes: [{ id: "x", name: " ", sheetId: "devices" }] })).toThrow(/name/u);
    expect(() => validateDocument({ ...document, lanes: [{ id: "x", name: "X", sheetId: "devices", kept: ["name"] }] })).toThrow(/columns/u);
  });
});
