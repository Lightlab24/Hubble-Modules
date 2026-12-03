import { describe, expect, it } from "vitest";
import { applySetupChange } from "../src/changes.js";
import {
  applyDeviceEditOps,
  defaultSwitcherDocument,
  deviceLines,
  feedingDevice,
  listedAfter,
  newDeviceName,
  SwitcherDocumentSchema,
  type DeviceEdit,
  type ListedDevice,
} from "../src/setup.js";
import type { SwitcherDeviceSettings } from "../src/switcher/index.js";

// Dec 2, 2026: "i also cant edit the IP on the router for specific TSL setups, i need to be able to
// edit the custom IP on there", then "i need to be able to setup and edit multiple things". Every
// TSL device on the switcher is listed and changed in place, and Send to takes any address.

const settings = (name: string, ip: string, change: Partial<SwitcherDeviceSettings> = {}): SwitcherDeviceSettings => ({
  name,
  ip,
  port: 5727,
  protocol: "3.1",
  transport: "udp",
  enabled: true,
  screen: 0,
  offset: 0,
  brightness: 1,
  center: false,
  fsfc: false,
  busName: false,
  umdId: false,
  oneSecond: false,
  header: false,
  ...change,
});
const device = (slot: number, name: string, ip: string, change: Partial<SwitcherDeviceSettings> = {}, read = true): ListedDevice => {
  const full = settings(name, ip, change);
  return {
    row: slot + 1,
    slot,
    type: "TSL UMD",
    driver: full.protocol === "5.0" ? "TSL 5" : "TSL 3.1",
    name,
    ip,
    port: full.port,
    enabled: full.enabled,
    settings: read ? full : null,
  };
};
const here = ["10.20.100.249"];
const switcher = (): ListedDevice[] => [
  device(0, "CP", "192.168.1.204", { port: 7788, enabled: false }),
  device(1, "ADAM", "10.20.100.249", { transport: "tcp" }),
  device(2, "RTR TALL", "10.20.50.50", { port: 4490 }),
  { ...device(3, "MV TALL", "10.20.60.12", { protocol: "5.0", port: 8900 }) },
  { row: 5, slot: 4, type: "RossTalk", driver: "RossTalk", name: "XPN", ip: "10.20.1.9", port: 7788, enabled: true, settings: null },
];

describe("the table of the switcher's TSL devices", () => {
  it("lists every TSL device, says which feeds Hubble, and leaves other kinds of device out", () => {
    const lines = deviceLines({ devices: switcher(), edits: {}, localAddresses: here });
    expect(lines.map((line) => [line.key, line.slot, line.status, line.here])).toEqual([
      ["CP", 0, "—", false],
      ["ADAM", 1, "Feeds Hubble", true],
      ["RTR TALL", 2, "—", false],
      ["MV TALL", 3, "—", false],
    ]);
    expect(lines.every((line) => line.unsent.length === 0)).toBe(true);
  });

  it("shows a change on top of what the switcher has, and only what differs is not sent", () => {
    const lines = deviceLines({
      devices: switcher(),
      edits: { "RTR TALL": { ip: "10.20.50.51" }, CP: { enabled: false }, ADAM: { name: "ADAM2", port: 5800 } },
      localAddresses: here,
    });
    const line = (key: string) => lines.find((item) => item.key === key)!;
    // Any address: one that isn't this computer is what the operator chose.
    expect(line("RTR TALL")).toMatchObject({ status: "Not sent", unsent: ["ip"], shown: { ip: "10.20.50.51" }, here: false });
    // A change back to what the switcher has is no change.
    expect(line("CP")).toMatchObject({ status: "—", unsent: [] });
    expect(line("ADAM")).toMatchObject({ unsent: ["name", "port"], shown: { name: "ADAM2", port: 5800 } });
  });

  it("leaves TSL 5.0 options out of a TSL 3.1 device's changes", () => {
    const lines = deviceLines({ devices: switcher(), edits: { CP: { screen: 4, header: true } }, localAddresses: here });
    expect(lines[0]!.unsent).toEqual([]);
    const five = deviceLines({ devices: switcher(), edits: { "MV TALL": { screen: 4, header: true } }, localAddresses: here });
    expect(five.find((line) => line.key === "MV TALL")!.unsent).toEqual(["screen", "header"]);
  });

  it("puts a device added here after the switcher's own, all of it not sent", () => {
    const lines = deviceLines({
      devices: switcher(),
      edits: { HUBBLE: { added: true, ...settings("HUBBLE", "10.20.100.249", { protocol: "5.0", port: 5728 }) } as DeviceEdit },
      localAddresses: here,
    });
    expect(lines.at(-1)).toMatchObject({ key: "HUBBLE", slot: null, added: true, status: "New · not sent", here: true });
    expect(lines.at(-1)!.unsent).toContain("ip");
  });

  it("can't change a device whose settings couldn't be read, and says how to", () => {
    const devices = switcher();
    devices[2] = device(2, "RTR TALL", "10.20.50.50", { port: 4490 }, false);
    const line = deviceLines({ devices, edits: {}, localAddresses: here })[2]!;
    expect(line).toMatchObject({ shown: null, status: "Read the switcher to edit", unsent: [] });
  });

  it("names a new device after the ones already there", () => {
    expect(newDeviceName(["CP", "ADAM"])).toBe("HUBBLE");
    expect(newDeviceName(["HUBBLE", "HUBBLE2"])).toBe("HUBBLE3");
  });

  it("finds the device feeding Hubble: one sending here, else the one an older page named", () => {
    expect(feedingDevice(switcher(), here, "")?.name).toBe("ADAM");
    expect(feedingDevice(switcher(), [], "RTR TALL")?.name).toBe("RTR TALL");
    expect(feedingDevice(switcher(), [], "")).toBeNull();
  });
});

describe("changes not sent, kept with the workspace", () => {
  it("are set and taken back setting by setting, and a device with none left is dropped", () => {
    let edits = applyDeviceEditOps({}, [{ key: "CP", set: { enabled: true, port: 7790 } }]);
    expect(edits).toEqual({ CP: { enabled: true, port: 7790 } });
    edits = applyDeviceEditOps(edits, [{ key: "CP", set: { port: null } }]);
    expect(edits).toEqual({ CP: { enabled: true } });
    edits = applyDeviceEditOps(edits, [{ key: "CP", set: { enabled: null } }]);
    expect(edits).toEqual({});
    edits = applyDeviceEditOps({ CP: { enabled: true }, ADAM: { port: 1 } }, [{ key: "CP", clear: true }]);
    expect(edits).toEqual({ ADAM: { port: 1 } });
  });

  it("from two windows both land, even on one device, and never undo the other's", () => {
    let value = defaultSwitcherDocument();
    value = applySetupChange(value, { edits: [{ key: "RTR TALL", set: { ip: "10.20.50.51" } }] }).value;
    // The second window read the setup before the first saved: its change still goes on top.
    value = applySetupChange(value, { edits: [{ key: "RTR TALL", set: { port: 4491 } }, { key: "CP", set: { enabled: true } }] }).value;
    expect(value.edits).toEqual({ "RTR TALL": { ip: "10.20.50.51", port: 4491 }, CP: { enabled: true } });
    expect(SwitcherDocumentSchema.parse(value).edits).toEqual(value.edits);
  });

  it("load from a setup saved before 1.7.0, which has none", () => {
    const old = { host: "10.20.20.41", device: "ADAM", name: "ADAM", sendTo: "", enabled: true, screen: 0, offset: 0, brightness: 1, center: false, fsfc: false, busName: false, umdId: false, oneSecond: false, header: false };
    const parsed = SwitcherDocumentSchema.parse(old);
    expect(parsed).toMatchObject({ host: "10.20.20.41", device: "ADAM", edits: {} });
  });

  it("refuse an address that isn't an IPv4 address, or a name the switcher can't keep", () => {
    expect(SwitcherDocumentSchema.safeParse({ edits: { CP: { ip: "10.20.50" } } }).success).toBe(false);
    expect(SwitcherDocumentSchema.safeParse({ edits: { CP: { ip: "0.0.0.0" } } }).success).toBe(false);
    expect(SwitcherDocumentSchema.safeParse({ edits: { CP: { name: "NINECHARS" } } }).success).toBe(false);
    expect(SwitcherDocumentSchema.safeParse({ edits: { CP: { ip: "172.16.4.9" } } }).success).toBe(true);
  });
});

describe("the devices after one is sent or deleted", () => {
  it("keep the settings last read for every other device, and take the sent one's", () => {
    const before = switcher();
    const rows = before.map(({ settings: _settings, ...row }) => row);
    rows[2] = { ...rows[2]!, ip: "10.20.50.51" };
    const after = listedAfter(rows, { ...rows[2]!, settings: settings("RTR TALL", "10.20.50.51", { port: 4490 }) }, before);
    expect(after.map((item) => [item.name, item.settings?.ip])).toEqual([
      ["CP", "192.168.1.204"],
      ["ADAM", "10.20.100.249"],
      ["RTR TALL", "10.20.50.51"],
      ["MV TALL", "10.20.60.12"],
    ]);
    // A deleted device is gone; one the list shows differently is read again next time.
    const changedElsewhere = listedAfter([{ ...rows[0]!, port: 9 }, rows[1]!], null, before);
    expect(changedElsewhere.map((item) => [item.name, item.settings === null])).toEqual([
      ["CP", true],
      ["ADAM", false],
    ]);
  });
});
