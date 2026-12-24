import { describe, expect, it, vi } from "vitest";
import type { ConnectionView } from "../../../packages/router-runtime/src/frontend/connection-view.js";
import type { RouterPageGuideContext } from "../../../packages/router-runtime/src/frontend/RouterView.js";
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
      groupNames: ["DIT"],
      salvoCount: 1,
      salvoNames: ["Color Check"],
      levelNamesCount: 0,
      sourceNames: [{ address: 1, label: "CAM A" }],
      destinationNames: [{ address: 1, label: "OLED 1" }],
      matrixKeys: 2,
      keyPressed: true,
    },
    openTab: vi.fn(),
    openView: vi.fn(),
    ensureLevelsOpen: vi.fn(),
    ...overrides,
  };
}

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

  it("covers KUMO HTTP port 80, Open Module Connections, Line 1/2 + On keys and lists, salvos 1-8, Matrix gestures, and Press a key", () => {
    const ctx = makeContext();
    const tabs = new Set(KUMO_SETUP_STOPS.map((stop) => stop.tab).filter(Boolean));
    expect(tabs).toEqual(new Set(["settings", "routes", "salvos", "names"]));

    const views = new Set(KUMO_SETUP_STOPS.map((stop) => stop.view).filter(Boolean));
    expect(views).toEqual(new Set(["patch", "routes"]));

    const allText = KUMO_SETUP_STOPS.map((stop) => {
      const summary =
        typeof stop.summary === "function" ? stop.summary(ctx) : stop.summary;
      const items = (stop.items ?? []).flat().join(" ");
      return `${stop.title} ${summary} ${items} ${stop.todo ?? ""}`;
    }).join("\n");

    for (const required of [
      "port 80",
      "CP2",
      "Open Module Connections",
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
      "AJA salvos 1–8",
      "Line 1",
      "Line 2",
      "On keys and lists",
      "8 characters",
      "Clear changes",
      "Rename on router",
      "Select SRC",
      "Select DST",
      "Take",
      "Group On/Off",
      "Recall Salvo",
      "Recall Router Salvo",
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
    const groupedStop = KUMO_SETUP_STOPS.find((s) => s.id === "matrix-grouped-actions")!;
    const stage = typeof groupedStop.stage === "function" ? groupedStop.stage(ctx) : groupedStop.stage!;
    expect(stage.laneHeader).toBe("Cart KUMO — DIT");
    expect(stage.target).toEqual(["action", "list"]);

    expect(formatKumoConnectionStatus(SAMPLE_CONNECTION)).toContain("KUMO 1616");
    expect(formatKumoConnectionStatus(SAMPLE_CONNECTION)).toContain("10.0.0.60:80");
    expect(formatKumoConnectionStatus(SAMPLE_CONNECTION)).toContain("16 × 16");
    expect(formatKumoAutomaticTakeStatus(true)).toContain("On");
    expect(formatKumoAutomaticTakeStatus(false)).toContain("Off");
    expect(KUMO_SETUP_GUIDE.buttonLabel).toBe("Setup tour");
    for (const step of KUMO_SETUP_STEPS) {
      if (step.done) expect(step.done(ctx), step.id).toBe(true);
    }
  });
});
