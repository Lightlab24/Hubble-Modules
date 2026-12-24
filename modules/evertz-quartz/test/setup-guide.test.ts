import { describe, expect, it } from "vitest";
import type { ConnectionView } from "../../../packages/router-runtime/src/frontend/connection-view.js";
import {
  QUARTZ_SETUP_GUIDE,
  QUARTZ_SETUP_STEPS,
  QUARTZ_SETUP_STOPS,
  formatQuartzAutomaticTakeStatus,
  formatQuartzConnectionStatus,
} from "../src/setup-guide.js";

const SAMPLE_CONNECTION: ConnectionView = {
  connectionId: "qz-1" as ConnectionView["connectionId"],
  name: "EQX Quartz",
  type: "evertz-quartz",
  schemaVersion: 1,
  enabled: true,
  simulated: false,
  host: "10.0.0.80",
  port: 4000,
  sourceLimit: 64,
  destinationLimit: 64,
  levels: 8,
  levelSystem: "16-level",
  detectedSourceCount: null,
  detectedDestinationCount: null,
  effectiveSourceCount: 64,
  effectiveDestinationCount: 64,
  status: "connected",
  requestTimeoutMs: 2000,
  reconnectDelayMs: 5000,
};

describe("Evertz Quartz in-module setup guide", () => {
  it("maps every stop to a declared setup step with unique stop IDs", () => {
    const stepIds = new Set(QUARTZ_SETUP_STEPS.map((step) => step.id));
    const stopIds = new Set<string>();
    for (const stop of QUARTZ_SETUP_STOPS) {
      expect(stepIds.has(stop.stepId), stop.id).toBe(true);
      expect(stopIds.has(stop.id), stop.id).toBe(false);
      stopIds.add(stop.id);
    }
    for (const step of QUARTZ_SETUP_STEPS) {
      expect(
        QUARTZ_SETUP_STOPS.some((stop) => stop.stepId === step.id),
        `step ${step.id} should have at least one stop`,
      ).toBe(true);
    }
  });

  it("covers AN65 Quartz protocol, MAGNUM/EQX ports, level systems, locks, salvos 1-32, Also on router, and all actions", () => {
    const tabs = new Set(QUARTZ_SETUP_STOPS.map((stop) => stop.tab).filter(Boolean));
    expect(tabs).toEqual(new Set(["settings", "routes", "salvos", "names"]));

    const views = new Set(QUARTZ_SETUP_STOPS.map((stop) => stop.view).filter(Boolean));
    expect(views).toEqual(new Set(["patch", "routes"]));

    const allText = QUARTZ_SETUP_STOPS.map((stop) => {
      const summary =
        typeof stop.summary === "function"
          ? stop.summary(SAMPLE_CONNECTION)
          : stop.summary;
      const items = (stop.items ?? []).flat().join(" ");
      return `${stop.title} ${summary} ${items} ${stop.todo ?? ""}`;
    }).join("\n");

    for (const required of [
      "4000–4003",
      "MAGNUM",
      ".#01",
      "16-level",
      "Simulated",
      "Automatic Take",
      "=K5",
      "Quartz salvos 1–32",
      "Also on router",
      "router-level-names",
      "Select SRC",
      "Select DST",
      "Take",
      "Group On/Off",
      "Recall Salvo",
      "Recall Router Salvo",
      "Lock Destination",
      "Unlock Destination",
      "Direct Route",
      "Refresh Router Names",
      "#37A65B",
    ]) {
      expect(allText, `guide should document ${required}`).toContain(required);
    }
  });

  it("formats live connection status and exposes Setup tour metadata", () => {
    expect(formatQuartzConnectionStatus(SAMPLE_CONNECTION)).toContain("EQX Quartz");
    expect(formatQuartzConnectionStatus(SAMPLE_CONNECTION)).toContain("10.0.0.80:4000");
    expect(formatQuartzConnectionStatus(SAMPLE_CONNECTION)).toContain("8 levels (16-level)");
    expect(formatQuartzAutomaticTakeStatus(true)).toContain("On");
    expect(formatQuartzAutomaticTakeStatus(false)).toContain("Off");
    expect(QUARTZ_SETUP_GUIDE.buttonLabel).toBe("Setup tour");
    expect(QUARTZ_SETUP_STEPS[0]!.done?.(SAMPLE_CONNECTION, false)).toBe(true);
  });
});
