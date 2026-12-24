import { describe, expect, it } from "vitest";
import type { ConnectionView } from "../../../packages/router-runtime/src/frontend/connection-view.js";
import {
  ROSS_SETUP_STEPS,
  ROSS_SETUP_STOPS,
  ROSS_ULTRIX_SETUP_GUIDE,
  formatPageAutomaticTakeStatus,
  formatRossConnectionStatus,
} from "../src/setup-guide.js";

const SAMPLE_CONNECTION: ConnectionView = {
  connectionId: "ross-1" as ConnectionView["connectionId"],
  name: "Stage Ultrix",
  type: "ross-ultrix-ogp",
  schemaVersion: 1,
  enabled: true,
  simulated: false,
  host: "10.0.0.50",
  port: 5254,
  sourceLimit: 65536,
  destinationLimit: 65536,
  detectedSourceCount: 1345,
  detectedDestinationCount: 213,
  effectiveSourceCount: 1345,
  effectiveDestinationCount: 213,
  levels: 17,
  status: "connected",
  requestTimeoutMs: 1000,
  reconnectDelayMs: 2000,
};

describe("Ross Ultrix OGP in-module setup guide", () => {
  it("maps every stop to a declared setup step with unique stop IDs", () => {
    const stepIds = new Set(ROSS_SETUP_STEPS.map((step) => step.id));
    const stopIds = new Set<string>();
    for (const stop of ROSS_SETUP_STOPS) {
      expect(stepIds.has(stop.stepId), stop.id).toBe(true);
      expect(stopIds.has(stop.id), stop.id).toBe(false);
      stopIds.add(stop.id);
    }
    for (const step of ROSS_SETUP_STEPS) {
      expect(
        ROSS_SETUP_STOPS.some((stop) => stop.stepId === step.id),
        `step ${step.id} should have at least one stop`,
      ).toBe(true);
    }
  });

  it("covers all four Router page tabs, both Routes views, Button Matrix actions, and troubleshooting", () => {
    const tabs = new Set(ROSS_SETUP_STOPS.map((stop) => stop.tab).filter(Boolean));
    expect(tabs).toEqual(new Set(["settings", "routes", "salvos", "names"]));

    const views = new Set(ROSS_SETUP_STOPS.map((stop) => stop.view).filter(Boolean));
    expect(views).toEqual(new Set(["patch", "routes"]));

    const stageStops = ROSS_SETUP_STOPS.filter((stop) => stop.stage !== undefined);
    expect(stageStops.length).toBeGreaterThanOrEqual(4);

    const allText = ROSS_SETUP_STOPS.map((stop) => {
      const summary =
        typeof stop.summary === "function"
          ? stop.summary(SAMPLE_CONNECTION)
          : stop.summary;
      const items = (stop.items ?? []).flat().join(" ");
      return `${stop.title} ${summary} ${items} ${stop.todo ?? ""}`;
    }).join("\n");

    for (const required of [
      "5254",
      "8080",
      "Auto Save",
      "Simulated",
      "Max",
      "Automatic Take",
      "=K5",
      "Select SRC",
      "Select DST",
      "Take",
      "Group On/Off",
      "Recall Salvo",
      "Direct Route",
      "Refresh Router Names",
      "#37A65B",
      "router-salvos",
      "router-level-names",
    ]) {
      expect(allText, `guide should document ${required}`).toContain(required);
    }
  });

  it("formats live connection and page Automatic Take status accurately", () => {
    const physical = formatRossConnectionStatus(SAMPLE_CONNECTION);
    expect(physical).toContain("Stage Ultrix");
    expect(physical).toContain("10.0.0.50:5254");
    expect(physical).toContain("1345 reported");
    expect(physical).toContain("213 reported");
    expect(physical).toContain("17 levels");

    const simulated = formatRossConnectionStatus({
      ...SAMPLE_CONNECTION,
      simulated: true,
      detectedSourceCount: null,
      detectedDestinationCount: null,
    });
    expect(simulated).toContain("Simulated Ultrix");
    expect(simulated).not.toContain("10.0.0.50:5254");

    expect(formatPageAutomaticTakeStatus(true)).toContain("On");
    expect(formatPageAutomaticTakeStatus(false)).toContain("Off");
  });

  it("exposes Hubble page-kit Setup tour header label", () => {
    expect(ROSS_ULTRIX_SETUP_GUIDE.buttonLabel).toBe("Setup tour");
    expect(ROSS_ULTRIX_SETUP_GUIDE.stops).toBe(ROSS_SETUP_STOPS);
    expect(ROSS_ULTRIX_SETUP_GUIDE.steps).toBe(ROSS_SETUP_STEPS);
  });
});
