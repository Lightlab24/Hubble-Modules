import { describe, expect, it } from "vitest";
import type { ConnectionView } from "../../../packages/router-runtime/src/frontend/connection-view.js";
import {
  KUMO_SETUP_GUIDE,
  KUMO_SETUP_STEPS,
  KUMO_SETUP_STOPS,
  formatKumoAutomaticTakeStatus,
  formatKumoConnectionStatus,
} from "../src/setup-guide.js";

const SAMPLE_CONNECTION: ConnectionView = {
  connectionId: "kumo-1" as ConnectionView["connectionId"],
  name: "Cart KUMO",
  type: "aja-kumo",
  schemaVersion: 1,
  enabled: true,
  simulated: false,
  host: "10.0.0.60",
  port: 80,
  sourceLimit: undefined,
  destinationLimit: undefined,
  modelName: "KUMO 1616",
  detectedSourceCount: 16,
  detectedDestinationCount: 16,
  effectiveSourceCount: 16,
  effectiveDestinationCount: 16,
  status: "connected",
  requestTimeoutMs: 3000,
  reconnectDelayMs: 5000,
};

describe("AJA KUMO in-module setup guide", () => {
  it("maps every stop to a declared setup step with unique stop IDs", () => {
    const stepIds = new Set(KUMO_SETUP_STEPS.map((step) => step.id));
    const stopIds = new Set<string>();
    for (const stop of KUMO_SETUP_STOPS) {
      expect(stepIds.has(stop.stepId), stop.id).toBe(true);
      expect(stopIds.has(stop.id), stop.id).toBe(false);
      stopIds.add(stop.id);
    }
    for (const step of KUMO_SETUP_STEPS) {
      expect(
        KUMO_SETUP_STOPS.some((stop) => stop.stepId === step.id),
        `step ${step.id} should have at least one stop`,
      ).toBe(true);
    }
  });

  it("covers KUMO HTTP port 80, password, Line 1/2 8-char limit, salvos 1-8, CP2 panel check, and all actions", () => {
    const tabs = new Set(KUMO_SETUP_STOPS.map((stop) => stop.tab).filter(Boolean));
    expect(tabs).toEqual(new Set(["settings", "routes", "salvos", "names"]));

    const views = new Set(KUMO_SETUP_STOPS.map((stop) => stop.view).filter(Boolean));
    expect(views).toEqual(new Set(["patch", "routes"]));

    const allText = KUMO_SETUP_STOPS.map((stop) => {
      const summary =
        typeof stop.summary === "function"
          ? stop.summary(SAMPLE_CONNECTION)
          : stop.summary;
      const items = (stop.items ?? []).flat().join(" ");
      return `${stop.title} ${summary} ${items} ${stop.todo ?? ""}`;
    }).join("\n");

    for (const required of [
      "port 80",
      "CP2",
      "Module Connections",
      "Simulated",
      "Max",
      "Automatic Take",
      "=K5",
      "Line 1",
      "Line 2",
      "8 characters",
      "AJA salvos 1–8",
      "Select SRC",
      "Select DST",
      "Take",
      "Group On/Off",
      "Recall Salvo",
      "Recall Router Salvo",
      "Direct Route",
      "Refresh Router Names",
      "#37A65B",
    ]) {
      expect(allText, `guide should document ${required}`).toContain(required);
    }
  });

  it("formats live connection status and exposes Setup tour metadata", () => {
    expect(formatKumoConnectionStatus(SAMPLE_CONNECTION)).toContain("KUMO 1616");
    expect(formatKumoConnectionStatus(SAMPLE_CONNECTION)).toContain("10.0.0.60:80");
    expect(formatKumoConnectionStatus(SAMPLE_CONNECTION)).toContain("16 sources, 16 destinations");
    expect(formatKumoAutomaticTakeStatus(true)).toContain("On");
    expect(formatKumoAutomaticTakeStatus(false)).toContain("Off");
    expect(KUMO_SETUP_GUIDE.buttonLabel).toBe("Setup tour");
    expect(KUMO_SETUP_STEPS[0]!.done?.(SAMPLE_CONNECTION, false)).toBe(true);
  });
});
