import { describe, expect, it, vi } from "vitest";
import type { ConnectionView } from "../../../packages/router-runtime/src/frontend/connection-view.js";
import type { RouterPageGuideContext } from "../../../packages/router-runtime/src/frontend/RouterView.js";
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
      groupNames: ["TX"],
      salvoCount: 1,
      salvoNames: ["Air Clean"],
      levelNamesCount: 2,
      sourceNames: [{ address: 1, label: "BARS" }],
      destinationNames: [{ address: 1, label: "TX 1" }],
      matrixKeys: 5,
      keyPressed: true,
    },
    openTab: vi.fn(),
    openView: vi.fn(),
    ensureLevelsOpen: vi.fn(),
    ...overrides,
  };
}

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

  it("covers AN65 Quartz protocol, MAGNUM/EQX ports, level systems, Levels panel, locks, salvos 1-32, Also on router, and Press a key", () => {
    const ctx = makeContext();
    const tabs = new Set(QUARTZ_SETUP_STOPS.map((stop) => stop.tab).filter(Boolean));
    expect(tabs).toEqual(new Set(["settings", "routes", "salvos", "names"]));

    const views = new Set(QUARTZ_SETUP_STOPS.map((stop) => stop.view).filter(Boolean));
    expect(views).toEqual(new Set(["patch", "routes"]));

    const allText = QUARTZ_SETUP_STOPS.map((stop) => {
      const summary =
        typeof stop.summary === "function" ? stop.summary(ctx) : stop.summary;
      const items = (stop.items ?? []).flat().join(" ");
      return `${stop.title} ${summary} ${items} ${stop.todo ?? ""}`;
    }).join("\n");

    for (const required of [
      "4000–4003",
      "MAGNUM",
      ".#01",
      "Quartz level system",
      "Refresh interval",
      "Simulator",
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
      "Levels to change",
      "All levels",
      "View routes",
      "New salvo",
      "Set from on air",
      "All | In salvo",
      "Destinations − N +",
      "Quartz salvos 1–32",
      "Also on router",
      "router-level-names",
      "Refresh names",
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
      "Press a key",
    ]) {
      expect(allText, `guide should document ${required}`).toContain(required);
    }
  });

  it("hydrates live workspace names, auto-unfolds Levels, evaluates done checks, and formats connection status", () => {
    const ctx = makeContext();
    const groupedStop = QUARTZ_SETUP_STOPS.find((s) => s.id === "matrix-grouped-actions")!;
    const stage = typeof groupedStop.stage === "function" ? groupedStop.stage(ctx) : groupedStop.stage!;
    expect(stage.laneHeader).toBe("EQX Quartz — TX");
    expect(stage.target).toEqual(["action", "list"]);

    const levelsStop = QUARTZ_SETUP_STOPS.find((s) => s.id === "routes-levels-panel")!;
    levelsStop.onEnter?.(ctx);
    expect(ctx.ensureLevelsOpen).toHaveBeenCalledTimes(1);

    const alsoStop = QUARTZ_SETUP_STOPS.find((s) => s.id === "salvos-also-on-router")!;
    expect(alsoStop.selectors?.[0]).toBe('[data-tour-target="also-on-router"]');

    expect(formatQuartzConnectionStatus(SAMPLE_CONNECTION)).toContain("EQX Quartz");
    expect(formatQuartzConnectionStatus(SAMPLE_CONNECTION)).toContain("10.0.0.80:4000");
    expect(formatQuartzConnectionStatus(SAMPLE_CONNECTION)).toContain("64 × 64, 8 levels (16-level)");
    expect(formatQuartzAutomaticTakeStatus(true)).toContain("On");
    expect(formatQuartzAutomaticTakeStatus(false)).toContain("Off");
    expect(QUARTZ_SETUP_GUIDE.buttonLabel).toBe("Setup tour");
    for (const step of QUARTZ_SETUP_STEPS) {
      if (step.done) expect(step.done(ctx), step.id).toBe(true);
    }
  });
});
