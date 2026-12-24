import { describe, expect, it, vi } from "vitest";
import type { ConnectionView } from "../../../packages/router-runtime/src/frontend/connection-view.js";
import type { RouterPageGuideContext } from "../../../packages/router-runtime/src/frontend/RouterView.js";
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

function makeContext(
  overrides: Partial<RouterPageGuideContext> = {},
): RouterPageGuideContext {
  return {
    connection: SAMPLE_CONNECTION,
    tab: "settings",
    view: "patch",
    narrow: false,
    automaticTake: false,
    facts: {
      connected: true,
      groupCount: 1,
      groupNames: ["Program"],
      salvoCount: 1,
      salvoNames: ["Show Open"],
      levelNamesCount: 0,
      sourceNames: [{ address: 1, label: "CAM 1" }],
      destinationNames: [{ address: 1, label: "MON 1" }],
      matrixKeys: 3,
      keyPressed: true,
    },
    openTab: vi.fn(),
    openView: vi.fn(),
    ensureLevelsOpen: vi.fn(),
    ...overrides,
  };
}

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

  it("covers Videohub TCP port 9990, locks, 128-char labels, Matrix gestures, salvos, and Press a key", () => {
    const ctx = makeContext();
    const tabs = new Set(VIDEOHUB_SETUP_STOPS.map((stop) => stop.tab).filter(Boolean));
    expect(tabs).toEqual(new Set(["settings", "routes", "salvos", "names"]));

    const views = new Set(VIDEOHUB_SETUP_STOPS.map((stop) => stop.view).filter(Boolean));
    expect(views).toEqual(new Set(["patch", "routes"]));

    const allText = VIDEOHUB_SETUP_STOPS.map((stop) => {
      const summary =
        typeof stop.summary === "function" ? stop.summary(ctx) : stop.summary;
      const items = (stop.items ?? []).flat().join(" ");
      return `${stop.title} ${summary} ${items} ${stop.todo ?? ""}`;
    }).join("\n");

    for (const required of [
      "9990",
      "Simulator",
      "Max",
      "Save and reconnect",
      "Discard changes",
      "Button Matrix groups",
      "Add group",
      "Automatic Take on this page",
      "Number with the name on keys",
      "=K5",
      "Option (⌥)-drag diagonal 1:1",
      "Shift-click",
      "Fed only",
      "New salvo",
      "Set from on air",
      "All | In salvo",
      "Destinations − N +",
      "128 characters",
      "Clear changes",
      "Rename on router",
      "router-salvos",
      "Select SRC",
      "Select DST",
      "Take",
      "Group On/Off",
      "Recall Salvo",
      "Direct Route",
      "Refresh Router Names",
      "#37A65B",
      "Press a key",
    ]) {
      expect(allText, `guide should document ${required}`).toContain(required);
    }
  });

  it("hydrates live workspace names, evaluates done checks, and formats connection status", () => {
    const ctx = makeContext();
    const groupedStop = VIDEOHUB_SETUP_STOPS.find((s) => s.id === "matrix-grouped-actions")!;
    const stage = typeof groupedStop.stage === "function" ? groupedStop.stage(ctx) : groupedStop.stage!;
    expect(stage.laneHeader).toBe("Rack Videohub — Program");
    expect(stage.target).toEqual(["action", "list"]);

    expect(formatVideohubConnectionStatus(SAMPLE_CONNECTION)).toContain("Smart Videohub 40x40");
    expect(formatVideohubConnectionStatus(SAMPLE_CONNECTION)).toContain("10.0.0.70:9990");
    expect(formatVideohubConnectionStatus(SAMPLE_CONNECTION)).toContain("40 × 40");
    expect(formatVideohubAutomaticTakeStatus(true)).toContain("On");
    expect(formatVideohubAutomaticTakeStatus(false)).toContain("Off");
    expect(VIDEOHUB_SETUP_GUIDE.buttonLabel).toBe("Setup tour");
    for (const step of VIDEOHUB_SETUP_STEPS) {
      if (step.done) expect(step.done(ctx), step.id).toBe(true);
    }
  });
});
