import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { addLane, applyMutation, colorFor, colorsOf, contrastRatio, defaultDocument, moveRowsToLane, PING_COLORS, setLanePaused, type DeviceRow, type PingDocument } from "../src/model.js";
import { answerColor, deviceState, deviceStatus } from "../src/status.js";

const device = (id: string, values: Record<string, string> = {}): DeviceRow => ({ id, values: { name: id, enabled: "TRUE", host: `10.0.0.${id.charCodeAt(0)}`, over: "", lost: "", ...values } });
/** Two lanes: Devices with a and b, and Cameras with c. */
function twoLanes(): PingDocument {
  const start = { ...defaultDocument(), devices: [device("a"), device("b"), device("c")] };
  const document = applyMutation(start, addLane(start, "cams", "devices", "Cameras"));
  return applyMutation(document, moveRowsToLane(document, ["c"], "cams")!);
}
const row = (document: PingDocument, id: string) => document.devices.find((item) => item.id === id)!;

describe("a device's Status", () => {
  it("is Online, in Hubble's green and bold, whenever the device answers, however slowly", () => {
    const document = twoLanes();
    const online = { text: "Online", tone: "healthy", own: "online" };
    expect(deviceStatus(document, row(document, "a"), "online")).toEqual(online);
    // Over its alert limit it is still Online: how long it took is the Now column's colour and the bars.
    expect(deviceStatus(document, row(document, "a"), "slow")).toEqual(online);
  });

  it("is Offline in Ping's own purple, with no dot of Hubble's, when it does not answer", () => {
    const document = twoLanes();
    expect(deviceStatus(document, row(document, "a"), "offline")).toEqual({ text: "Offline", tone: null, own: "offline" });
  });

  it("is Paused, never Offline, while its lane's switch or the page's is off", () => {
    let document = applyMutation(twoLanes(), setLanePaused(twoLanes(), "cams", true)!);
    const paused = { text: "Paused", tone: "off", own: null };
    // The worker's last word for it may have been Offline: a paused device still reads Paused.
    expect(deviceStatus(document, row(document, "c"), "offline")).toEqual(paused);
    expect(deviceState(document, row(document, "c"), "offline")).toBe("not-checked");
    // The other lane goes on.
    expect(deviceStatus(document, row(document, "a"), "online").text).toBe("Online");
    document = { ...document, settings: { ...document.settings, pinging: false } };
    expect(deviceStatus(document, row(document, "a"), "online")).toEqual(paused);
  });

  it("says why a device is not checked: switched off, or no address", () => {
    const document = twoLanes();
    expect(deviceStatus(document, device("x", { enabled: "FALSE" }), undefined)).toEqual({ text: "Not checked", tone: "off", own: "off" });
    expect(deviceStatus(document, device("y", { host: "" }), undefined)).toEqual({ text: "No IP address", tone: "off", own: null });
    expect(deviceStatus(document, row(document, "a"), undefined)).toEqual({ text: "Not checked", tone: "off", own: null });
  });
});

describe("the Now answer time's colour", () => {
  it("is its bar's colour: the Colors editor's levels where they are set", () => {
    const document = twoLanes();
    document.view.bands = { green: 5, yellow: 20, orange: 50 };
    const a = row(document, "a");
    expect([2, 5, 12, 40, 80].map((ms) => answerColor(document, a, ms))).toEqual([PING_COLORS.green, PING_COLORS.green, PING_COLORS.yellow, PING_COLORS.orange, PING_COLORS.red]);
    // The same colours the timeline and the strip draw for those times.
    for (const ms of [2, 12, 40, 80]) expect(answerColor(document, a, ms)).toBe(colorFor(colorsOf(document.view.bands, null), ms));
  });

  it("follows the device's alert limit until levels are set, as the bars do", () => {
    const document = twoLanes();
    document.settings.alertOverMs = 50;
    const a = row(document, "a");
    expect(answerColor(document, a, 30)).toBe(PING_COLORS.ok);
    expect(answerColor(document, a, 70)).toBe(PING_COLORS.warn);
    // Its own cell's limit wins over the page's.
    expect(answerColor(document, device("z", { over: "100" }), 70)).toBe(PING_COLORS.ok);
  });

  it("reads at 4.5:1 or more on a lane and a selected row, as does Online's green", () => {
    // Hubble's lane (#0e0f10) and selected row (#1b2836); --hubble-healthy is #10a37f (DESIGN.md).
    for (const ground of ["#0e0f10", "#1b2836"]) {
      for (const color of [PING_COLORS.ok, PING_COLORS.warn, PING_COLORS.green, PING_COLORS.yellow, PING_COLORS.orange, PING_COLORS.red]) expect(contrastRatio(color, ground)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio("#10a37f", ground)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("the page's stylesheet", () => {
  it("draws Online in Hubble's healthy green and bold, as a declared exception", () => {
    const css = readFileSync(new URL("../src/frontend.css", import.meta.url), "utf8");
    expect(css).toMatch(/\[data-hubble-own\]\[data-own=online\]\{color:var\(--hubble-healthy\);font-weight:600\}/u);
  });
});
