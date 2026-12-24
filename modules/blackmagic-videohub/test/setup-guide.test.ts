import { describe, expect, it } from "vitest";
import type { ConnectionView } from "../../../packages/router-runtime/src/frontend/connection-view.js";
import {
  VIDEOHUB_SETUP_GUIDE,
  VIDEOHUB_SETUP_STEPS,
  VIDEOHUB_SETUP_STOPS,
  formatVideohubAutomaticTakeStatus,
  formatVideohubConnectionStatus,
} from "../src/setup-guide.js";

const SAMPLE_CONNECTION: ConnectionView = {
  connectionId: "vh-1" as ConnectionView["connectionId"],
  name: "Rack Videohub",
  type: "blackmagic-videohub",
  schemaVersion: 1,
  enabled: true,
  simulated: false,
  host: "10.0.0.70",
  port: 9990,
  sourceLimit: undefined,
  destinationLimit: undefined,
  modelName: "Smart Videohub 40x40",
  detectedSourceCount: 40,
  detectedDestinationCount: 40,
  effectiveSourceCount: 40,
  effectiveDestinationCount: 40,
  status: "connected",
  requestTimeoutMs: 1000,
  reconnectDelayMs: 2000,
};

describe("Blackmagic Videohub in-module setup guide", () => {
  it("maps every stop to a declared setup step with unique stop IDs", () => {
    const stepIds = new Set(VIDEOHUB_SETUP_STEPS.map((step) => step.id));
    const stopIds = new Set<string>();
    for (const stop of VIDEOHUB_SETUP_STOPS) {
      expect(stepIds.has(stop.stepId), stop.id).toBe(true);
      expect(stopIds.has(stop.id), stop.id).toBe(false);
      stopIds.add(stop.id);
    }
    for (const step of VIDEOHUB_SETUP_STEPS) {
      expect(
        VIDEOHUB_SETUP_STOPS.some((stop) => stop.stepId === step.id),
        `step ${step.id} should have at least one stop`,
      ).toBe(true);
    }
  });

  it("covers Videohub TCP port 9990, one-based indexing, locks, 128-char labels, salvos, and all actions", () => {
    const tabs = new Set(VIDEOHUB_SETUP_STOPS.map((stop) => stop.tab).filter(Boolean));
    expect(tabs).toEqual(new Set(["settings", "routes", "salvos", "names"]));

    const views = new Set(VIDEOHUB_SETUP_STOPS.map((stop) => stop.view).filter(Boolean));
    expect(views).toEqual(new Set(["patch", "routes"]));

    const allText = VIDEOHUB_SETUP_STOPS.map((stop) => {
      const summary =
        typeof stop.summary === "function"
          ? stop.summary(SAMPLE_CONNECTION)
          : stop.summary;
      const items = (stop.items ?? []).flat().join(" ");
      return `${stop.title} ${summary} ${items} ${stop.todo ?? ""}`;
    }).join("\n");

    for (const required of [
      "9990",
      "Simulated",
      "Max",
      "Automatic Take",
      "=K5",
      "128 characters",
      "router-salvos",
      "Select SRC",
      "Select DST",
      "Take",
      "Group On/Off",
      "Recall Salvo",
      "Direct Route",
      "Refresh Router Names",
      "#37A65B",
    ]) {
      expect(allText, `guide should document ${required}`).toContain(required);
    }
  });

  it("formats live connection status and exposes Setup tour metadata", () => {
    expect(formatVideohubConnectionStatus(SAMPLE_CONNECTION)).toContain("Smart Videohub 40x40");
    expect(formatVideohubConnectionStatus(SAMPLE_CONNECTION)).toContain("10.0.0.70:9990");
    expect(formatVideohubConnectionStatus(SAMPLE_CONNECTION)).toContain("40 inputs, 40 outputs");
    expect(formatVideohubAutomaticTakeStatus(true)).toContain("On");
    expect(formatVideohubAutomaticTakeStatus(false)).toContain("Off");
    expect(VIDEOHUB_SETUP_GUIDE.buttonLabel).toBe("Setup tour");
    expect(VIDEOHUB_SETUP_STEPS[0]!.done?.(SAMPLE_CONNECTION, false)).toBe(true);
  });
});
