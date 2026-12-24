import { describe, expect, it, vi } from "vitest";
import type { ConnectionView } from "../../../packages/router-runtime/src/frontend/connection-view.js";
import type { RouterPageGuideContext } from "../../../packages/router-runtime/src/frontend/RouterView.js";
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
      groupCount: 2,
      groupNames: ["Stage Left", "Stage Right"],
      salvoCount: 1,
      salvoNames: ["Walk In"],
      levelNamesCount: 3,
      sourceNames: [
        { address: 1, label: "CAM 1" },
        { address: 2, label: "CAM 2" },
      ],
      destinationNames: [
        { address: 1, label: "PGM MON" },
        { address: 2, label: "PVW MON" },
        { address: 3, label: "AUX 1" },
      ],
      matrixKeys: 4,
      keyPressed: true,
    },
    openTab: vi.fn(),
    openView: vi.fn(),
    ensureLevelsOpen: vi.fn(),
    ...overrides,
  };
}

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

  it("covers all tabs, Matrix gestures, Levels panel, Destinations, Salvos, Names/Levels, Button Matrix, and Press a key", () => {
    const ctx = makeContext();
    const tabs = new Set(ROSS_SETUP_STOPS.map((stop) => stop.tab).filter(Boolean));
    expect(tabs).toEqual(new Set(["settings", "routes", "salvos", "names"]));

    const views = new Set(ROSS_SETUP_STOPS.map((stop) => stop.view).filter(Boolean));
    expect(views).toEqual(new Set(["patch", "routes"]));

    const stageStops = ROSS_SETUP_STOPS.filter((stop) => stop.stage !== undefined);
    expect(stageStops.length).toBeGreaterThanOrEqual(4);

    const allText = ROSS_SETUP_STOPS.map((stop) => {
      const summary =
        typeof stop.summary === "function" ? stop.summary(ctx) : stop.summary;
      const items = (stop.items ?? []).flat().join(" ");
      return `${stop.title} ${summary} ${items} ${stop.todo ?? ""}`;
    }).join("\n");

    for (const required of [
      "5254",
      "8080",
      "Auto Save",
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
      "Clear staged",
      "Refresh selected destinations",
      "Levels to change",
      "All levels",
      "View routes",
      "Unassigned",
      "New salvo",
      "Set from on air",
      "All | In salvo",
      "Destinations − N +",
      "Clear changes",
      "Rename on router",
      "Refresh names",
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
      "Press a key",
    ]) {
      expect(allText, `guide should document ${required}`).toContain(required);
    }
  });

  it("hydrates Button Matrix stages from live workspace names and uses dynamic simulated dimensions", () => {
    const ctx = makeContext({
      connection: {
        ...SAMPLE_CONNECTION,
        simulated: true,
        sourceLimit: 40,
        destinationLimit: 40,
        detectedSourceCount: 40,
        detectedDestinationCount: 40,
        effectiveSourceCount: 40,
        effectiveDestinationCount: 40,
      },
    });
    const modeStop = ROSS_SETUP_STOPS.find((s) => s.id === "prerequisites-and-mode")!;
    const modeSummary = typeof modeStop.summary === "function" ? modeStop.summary(ctx) : modeStop.summary;
    expect(modeSummary).toContain("40 × 40, 17 levels");
    expect(modeSummary).not.toContain("152 × 152, 17 levels");

    const groupedStop = ROSS_SETUP_STOPS.find((s) => s.id === "matrix-grouped-actions")!;
    const stage = typeof groupedStop.stage === "function" ? groupedStop.stage(ctx) : groupedStop.stage!;
    expect(stage.laneHeader).toBe("Stage Ultrix — Stage Left");
    expect(stage.target).toEqual(["action", "list"]);
    expect(stage.actionList?.[0]?.items).toContain("Select SRC — Stage Left");
    expect(stage.rows[3]?.[0]).toBe("Walk In");

    const levelsStop = ROSS_SETUP_STOPS.find((s) => s.id === "routes-levels-panel")!;
    levelsStop.onEnter?.(ctx);
    expect(ctx.ensureLevelsOpen).toHaveBeenCalledTimes(1);
  });

  it("evaluates live step completion predicates and formats status lines", () => {
    const ctx = makeContext();
    for (const step of ROSS_SETUP_STEPS) {
      if (step.done) expect(step.done(ctx), step.id).toBe(true);
    }
    const physical = formatRossConnectionStatus(SAMPLE_CONNECTION);
    expect(physical).toContain("Stage Ultrix");
    expect(physical).toContain("10.0.0.50:5254");
    expect(physical).toContain("1345 reported");
    expect(physical).toContain("213 reported");
    expect(physical).toContain("17 levels");

    const simulated = formatRossConnectionStatus({
      ...SAMPLE_CONNECTION,
      simulated: true,
      sourceLimit: 40,
      destinationLimit: 40,
      effectiveSourceCount: 40,
      effectiveDestinationCount: 40,
    });
    expect(simulated).toContain("Simulated Ultrix");
    expect(simulated).toContain("40 × 40, 17 levels");
    expect(simulated).not.toContain("10.0.0.50:5254");

    expect(formatPageAutomaticTakeStatus(true)).toContain("On");
    expect(formatPageAutomaticTakeStatus(false)).toContain("Off");
    expect(ROSS_ULTRIX_SETUP_GUIDE.buttonLabel).toBe("Setup tour");
  });
});
