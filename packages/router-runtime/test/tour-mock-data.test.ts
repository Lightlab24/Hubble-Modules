import { describe, expect, it, afterEach } from "vitest";
import type { ConnectionView } from "../src/frontend/connection-view.js";
import {
  createTourSampleDestinationLocks,
  createTourSampleGroups,
  createTourSampleLevelNames,
  createTourSampleNamesView,
  createTourSampleRouterConnection,
  createTourSampleRouterState,
  needsTourSampleHubbleSalvos,
  needsTourSampleNames,
  needsTourSampleRouterState,
  resolveTourSalvosView,
  TOUR_SAMPLE_DESTINATIONS,
  TOUR_SAMPLE_SOURCES,
} from "../src/frontend/tour-mock-data.js";
import {
  levelName,
  setTourSampleLevelNames,
} from "../src/frontend/level-names-client.js";
import { levelName as sheetLevelName } from "../src/frontend/routes-sheet-model.js";
import { EMPTY_SALVO_DOCUMENT } from "../src/salvos.js";
import { ConnectionIdSchema } from "../src/schema/primitives.js";
import type { SalvoView } from "../src/frontend/salvo-client.js";
import type { NamesView } from "../src/frontend/names-client.js";

const ROSS_CONNECTION: ConnectionView = {
  schemaVersion: 1,
  connectionId: ConnectionIdSchema.parse("11111111-1111-4111-8111-111111111111"),
  name: "Ross Ultrix",
  type: "ross-ultrix-ogp",
  enabled: true,
  simulated: false,
  status: "disconnected",
  host: "",
  port: 5254,
  sourceLimit: 65536,
  destinationLimit: 65536,
  levels: 17,
  requestTimeoutMs: 1000,
  reconnectDelayMs: 2000,
  detectedSourceCount: null,
  detectedDestinationCount: null,
  effectiveSourceCount: null,
  effectiveDestinationCount: null,
};

const KUMO_CONNECTION: ConnectionView = {
  schemaVersion: 1,
  connectionId: ConnectionIdSchema.parse("22222222-2222-4222-8222-222222222222"),
  name: "AJA KUMO",
  type: "aja-kumo",
  enabled: true,
  simulated: false,
  status: "disconnected",
  host: "",
  port: 80,
  sourceLimit: undefined,
  destinationLimit: undefined,
  requestTimeoutMs: 3000,
  reconnectDelayMs: 5000,
  detectedSourceCount: null,
  detectedDestinationCount: null,
  effectiveSourceCount: null,
  effectiveDestinationCount: null,
  modelName: null,
};

const VIDEOHUB_CONNECTION: ConnectionView = {
  schemaVersion: 1,
  connectionId: ConnectionIdSchema.parse("33333333-3333-4333-8333-333333333333"),
  name: "Blackmagic Videohub",
  type: "blackmagic-videohub",
  enabled: true,
  simulated: false,
  status: "disconnected",
  host: "",
  port: 9990,
  sourceLimit: undefined,
  destinationLimit: undefined,
  requestTimeoutMs: 1000,
  reconnectDelayMs: 2000,
  detectedSourceCount: null,
  detectedDestinationCount: null,
  effectiveSourceCount: null,
  effectiveDestinationCount: null,
  modelName: null,
};

const QUARTZ_CONNECTION: ConnectionView = {
  schemaVersion: 1,
  connectionId: ConnectionIdSchema.parse("44444444-4444-4444-8444-444444444444"),
  name: "Evertz Quartz",
  type: "evertz-quartz",
  enabled: true,
  simulated: false,
  status: "disconnected",
  host: "",
  port: 4000,
  sourceLimit: 32,
  destinationLimit: 32,
  levels: 16,
  levelSystem: "16-level",
  requestTimeoutMs: 2000,
  reconnectDelayMs: 5000,
  detectedSourceCount: null,
  detectedDestinationCount: null,
  effectiveSourceCount: null,
  effectiveDestinationCount: null,
  destinationLocks: [],
};

afterEach(() => {
  setTourSampleLevelNames(null);
});

describe("tour-mock-data", () => {
  it("builds valid RouterState with broadcast labels, live routes, breakaway, and staged amber pick", () => {
    const rossState = createTourSampleRouterState(ROSS_CONNECTION);
    expect(rossState.transport).toBe("connected");
    expect(rossState.sync).toBe("ready");
    expect(rossState.levels).toBe(17);
    expect(rossState.sources.size).toBe(TOUR_SAMPLE_SOURCES.length);
    expect(rossState.destinations.size).toBe(TOUR_SAMPLE_DESTINATIONS.length);
    expect(rossState.sources.get(1)?.label).toBe("CAM 1");
    expect(rossState.destinations.get(1)?.label).toBe("PGM");
    expect(rossState.destinations.get(2)?.label).toBe("PVW");
    // Staged CAM 3 onto PVW (leaving CAM 2)
    expect(rossState.drafts).toHaveLength(1);
    expect(rossState.drafts[0]?.destination).toBe(2);
    expect(rossState.drafts[0]?.source).toBe(3);
    expect(rossState.drafts[0]?.status).toBe("staged");
    // Breakaway example on REC 2 (level 1 = CAM 2, level 2 = DDR 1)
    expect(rossState.destinations.get(8)?.routes.get(1)).toBe(2);
    expect(rossState.destinations.get(8)?.routes.get(2)).toBe(7);

    // Single-level routers stay single-level
    const kumoState = createTourSampleRouterState(KUMO_CONNECTION);
    expect(kumoState.levels).toBe(1);
    expect(kumoState.drafts).toHaveLength(1);
    const vhState = createTourSampleRouterState(VIDEOHUB_CONNECTION);
    expect(vhState.levels).toBe(1);
  });

  it("detects when live router state needs sample data and wraps sample connection as read-only", async () => {
    expect(needsTourSampleRouterState("failed", null)).toBe(true);
    expect(needsTourSampleRouterState("connecting", null)).toBe(true);
    const sampleState = createTourSampleRouterState(ROSS_CONNECTION);
    expect(needsTourSampleRouterState("ready", sampleState)).toBe(false);

    const conn = createTourSampleRouterConnection(sampleState);
    expect(conn.status).toBe("ready");
    expect(conn.state).toBe(sampleState);
    expect(conn.changeStagedRoutes([])).toBe("unchanged");
    await expect(conn.submitTake()).resolves.toBeUndefined();
    await expect(conn.sendRoutes([])).resolves.toBeNull();
  });

  it("supplies sample groups, locks, and brand-accurate salvos (including AJA 1-8 and Quartz 1-32 Also on router)", () => {
    const groups = createTourSampleGroups();
    expect(groups.map((g) => g.name)).toEqual(["Program", "Preview"]);
    expect(groups[0]?.automaticTake).toBe(true);
    expect(groups[1]?.automaticTake).toBe(false);

    expect(createTourSampleDestinationLocks(QUARTZ_CONNECTION)).toEqual([
      { destination: 9, owner: 3 },
    ]);
    expect(createTourSampleDestinationLocks(ROSS_CONNECTION)).toBeUndefined();

    const emptySalvos: SalvoView = {
      loaded: true,
      document: EMPTY_SALVO_DOCUMENT,
      saving: false,
      router: null,
    };
    expect(needsTourSampleHubbleSalvos(emptySalvos)).toBe(true);

    const kumoResolved = resolveTourSalvosView(KUMO_CONNECTION, 1, emptySalvos);
    expect(kumoResolved.usingSampleHubble).toBe(true);
    expect(kumoResolved.usingSampleRouter).toBe(true);
    expect(kumoResolved.view.document.salvos.map((s) => s.name)).toEqual([
      "Show Open",
      "Commercial Break",
    ]);
    expect(kumoResolved.view.router?.label).toBe("AJA salvos");
    expect(kumoResolved.view.router?.salvos).toHaveLength(8);
    expect(kumoResolved.view.router?.keeps).toBeUndefined();

    const quartzResolved = resolveTourSalvosView(QUARTZ_CONNECTION, 16, emptySalvos);
    expect(quartzResolved.usingSampleHubble).toBe(true);
    expect(quartzResolved.usingSampleRouter).toBe(true);
    expect(quartzResolved.view.router?.label).toBe("Quartz salvos");
    expect(quartzResolved.view.router?.salvos).toHaveLength(32);
    expect(quartzResolved.view.router?.keeps).toBe(true);
    expect(quartzResolved.view.document.onRouter?.[0]?.routerSalvo).toBe(1);
  });

  it("produces brand-accurate Names views and cleanly toggles transient level names without persisting", () => {
    const emptyNames: NamesView = {
      loaded: false,
      failure: "Disconnected",
      sources: [],
      destinations: [],
      layout: "name-description",
      router: "",
      blocked: null,
      staged: new Map(),
      refused: new Map(),
      sendFailure: null,
      changedCount: 0,
      sending: false,
    };
    expect(needsTourSampleNames(emptyNames)).toBe(true);

    const rossNames = createTourSampleNamesView(ROSS_CONNECTION);
    expect(rossNames.layout).toBe("name-description");
    expect(rossNames.sources[0]?.description).toBe("Studio A Wide");

    const kumoNames = createTourSampleNamesView(KUMO_CONNECTION);
    expect(kumoNames.layout).toBe("two-lines");
    for (const entry of [...kumoNames.sources, ...kumoNames.destinations]) {
      expect((entry.line1 ?? "").length).toBeLessThanOrEqual(8);
      expect((entry.line2 ?? "").length).toBeLessThanOrEqual(8);
    }

    const quartzNames = createTourSampleNamesView(QUARTZ_CONNECTION);
    expect(quartzNames.layout).toBe("name");
    expect(quartzNames.blocked).toContain("read-only");

    expect(levelName(1, "name")).toBe("Level 1");
    expect(sheetLevelName(1)).toBe("L1");
    setTourSampleLevelNames(createTourSampleLevelNames(17));
    expect(levelName(1, "name")).toBe("Video");
    expect(levelName(1, "short")).toBe("VID");
    expect(sheetLevelName(1)).toBe("Video");
    expect(sheetLevelName(2)).toBe("Audio 1");
    expect(levelName(2, "name")).toBe("Audio 1");
    expect(levelName(17, "name")).toBe("Timecode");
    setTourSampleLevelNames(null);
    expect(levelName(1, "name")).toBe("Level 1");
    expect(sheetLevelName(1)).toBe("L1");
  });
});
