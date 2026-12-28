import type { ConnectionView } from "./connection-view.js";
import type { RouterConnection } from "./use-router-state.js";
import {
  createRouterState,
  selectSource,
  stageMapping,
  type RouterState,
} from "./router-state.js";
import type { SalvoView } from "./salvo-client.js";
import type { NamesView } from "./names-client.js";
import type { LevelNameEntry } from "../level-names.js";
import type { RouterNameEntry, RouterNameLayout } from "../router-names.js";
import type { ButtonMatrixSettingsRow } from "./button-matrix-settings.js";
import { salvoMappings, salvoRoutesKey, type Salvo, type SalvoDocument } from "../salvos.js";
import type { RouterOwnSalvo, RouterOwnSalvos } from "../salvo-page.js";

/**
 * Read-only sample data shown during the in-module Setup tour whenever live router or workspace
 * state is disconnected, empty, or unconfigured. Never persisted to workspace documents and never
 * sent to any router; cleared immediately when the Setup tour closes.
 */

export const TOUR_SAMPLE_NOTICE =
  "Sample data shown during Setup tour. Nothing is saved or sent to any router.";

interface SampleEndpointDef {
  readonly address: number;
  readonly name: string;
  readonly description: string;
  /** KUMO two-line labels (max 8 chars each per firmware limits). */
  readonly line1: string;
  readonly line2: string;
}

export const TOUR_SAMPLE_SOURCES: readonly SampleEndpointDef[] = [
  { address: 1, name: "CAM 1", description: "Studio A Wide", line1: "CAM 1", line2: "STUDIO A" },
  { address: 2, name: "CAM 2", description: "Studio A Tight", line1: "CAM 2", line2: "TIGHT" },
  { address: 3, name: "CAM 3", description: "Jib Crane", line1: "CAM 3", line2: "JIB" },
  { address: 4, name: "CAM 4", description: "Steadicam", line1: "CAM 4", line2: "STEADI" },
  { address: 5, name: "GFX 1", description: "Chyron Prime A", line1: "GFX 1", line2: "CHYRON" },
  { address: 6, name: "GFX 2", description: "Chyron Prime B", line1: "GFX 2", line2: "BUG" },
  { address: 7, name: "DDR 1", description: "Playback Main", line1: "DDR 1", line2: "PLAY A" },
  { address: 8, name: "DDR 2", description: "Playback Backup", line1: "DDR 2", line2: "PLAY B" },
  { address: 9, name: "SAT 1", description: "Remote Feed 1", line1: "SAT 1", line2: "REMOTE 1" },
  { address: 10, name: "SAT 2", description: "Remote Feed 2", line1: "SAT 2", line2: "REMOTE 2" },
  { address: 11, name: "BARS", description: "Color Bars 1080p", line1: "BARS", line2: "TEST" },
  { address: 12, name: "BLACK", description: "Reference Black", line1: "BLACK", line2: "REF" },
];

export const TOUR_SAMPLE_DESTINATIONS: readonly SampleEndpointDef[] = [
  { address: 1, name: "PGM", description: "Program Out", line1: "PGM", line2: "MAIN" },
  { address: 2, name: "PVW", description: "Preview Bus", line1: "PVW", line2: "BUS" },
  { address: 3, name: "AUX 1", description: "Stage Wall Left", line1: "AUX 1", line2: "WALL L" },
  { address: 4, name: "AUX 2", description: "Stage Wall Right", line1: "AUX 2", line2: "WALL R" },
  { address: 5, name: "MV 1", description: "Multiviewer A", line1: "MV 1", line2: "QUAD A" },
  { address: 6, name: "MV 2", description: "Multiviewer B", line1: "MV 2", line2: "QUAD B" },
  { address: 7, name: "REC 1", description: "ISO Recorder 1", line1: "REC 1", line2: "ISO 1" },
  { address: 8, name: "REC 2", description: "ISO Recorder 2", line1: "REC 2", line2: "ISO 2" },
  { address: 9, name: "TX 1", description: "Encoder Primary", line1: "TX 1", line2: "ENC 1" },
  { address: 10, name: "TX 2", description: "Encoder Backup", line1: "TX 2", line2: "ENC 2" },
];

const SAMPLE_LISTENER_ID = "00000000-0000-4000-8000-000000000001";
const SAMPLE_GENERATION_ID = "00000000-0000-4000-8000-000000000002";
const SAMPLE_MAPPING_ID = "00000000-0000-4000-8000-000000000003";

/** True when a router connection supports multiple routing levels (Ross Ultrix, Evertz Quartz). */
export function connectionHasLevels(connection: ConnectionView): boolean {
  return (
    connection.type === "ross-ultrix-ogp" ||
    connection.type === "evertz-quartz"
  );
}

/** Number of levels to display in tour sample data for this router connection. */
export function sampleLevelCountForConnection(connection: ConnectionView): number {
  if (!connectionHasLevels(connection)) return 1;
  const raw = "levels" in connection && typeof connection.levels === "number" ? connection.levels : 16;
  return Math.max(2, Math.min(256, Math.floor(raw)));
}

/** Realistic broadcast level labels (Video, Audio 1..N, Timecode) for multi-level routers. */
export function createTourSampleLevelNames(
  count: number,
): ReadonlyMap<number, Pick<LevelNameEntry, "name" | "short">> {
  const map = new Map<number, Pick<LevelNameEntry, "name" | "short">>();
  if (count <= 1) return map;
  for (let level = 1; level <= count; level++) {
    if (level === 1) {
      map.set(level, { name: "Video", short: "VID" });
    } else if (count >= 17 && level === 17) {
      map.set(level, { name: "Timecode", short: "TC" });
    } else if (level <= 16) {
      map.set(level, { name: `Audio ${String(level - 1)}`, short: `A${String(level - 1)}` });
    } else {
      map.set(level, { name: `Level ${String(level)}`, short: `L${String(level)}` });
    }
  }
  return map;
}

/** True when live route state is disconnected, still loading, failed, or has no loaded endpoints. */
export function needsTourSampleRouterState(
  status: RouterConnection["status"],
  state: RouterState | null,
): boolean {
  if (status !== "ready" || state === null) return true;
  if (state.transport !== "connected" || state.sync !== "ready") return true;
  if (state.sources.size === 0 || state.destinations.size === 0) return true;
  return false;
}

/**
 * Builds a realistic, read-only RouterState for the Setup tour with broadcast labels, active
 * crosspoints, a multi-level breakaway example (on Ross/Quartz), and one staged amber pick on PVW
 * (showing both the amber staged dot and the hollow leaving ring).
 */
export function createTourSampleRouterState(connection: ConnectionView): RouterState {
  const levels = sampleLevelCountForConnection(connection);
  const allLevels = Array.from({ length: levels }, (_, index) => index + 1);
  const version = { generation: SAMPLE_GENERATION_ID, revision: 1 };

  const primaryRouteByDestination: Readonly<Record<number, number>> = {
    1: 1, // PGM <- CAM 1
    2: 2, // PVW <- CAM 2 (CAM 3 staged in amber below!)
    3: 5, // AUX 1 <- GFX 1
    4: 3, // AUX 2 <- CAM 3
    5: 4, // MV 1 <- CAM 4
    6: 7, // MV 2 <- DDR 1
    7: 1, // REC 1 <- CAM 1
    8: 8, // REC 2 <- DDR 2 (or breakaway Video=CAM 2, Audio=DDR 1 on multi-level)
    9: 1, // TX 1 <- CAM 1
    10: 11, // TX 2 <- BARS
  };

  const sources = TOUR_SAMPLE_SOURCES.map(({ address, name }) => ({
    address,
    label: name,
  }));

  const destinations = TOUR_SAMPLE_DESTINATIONS.map(({ address, name }) => {
    const routes = allLevels.map((level) => {
      if (address === 8 && levels > 1) {
        // Split-level breakaway so multi-level Matrix shows a realistic half-dot example.
        return { level, source: level === 1 ? 2 : 7 };
      }
      return { level, source: primaryRouteByDestination[address] ?? 1 };
    });
    return {
      address,
      label: name,
      routes,
    };
  });

  const knownCrosspointCount = destinations.reduce(
    (sum, entry) => sum + entry.routes.length,
    0,
  );

  const base = createRouterState({
    listenerId: SAMPLE_LISTENER_ID,
    lastEventSequence: 1,
    connectionId: connection.connectionId,
    version,
    labelRevision: 1,
    transport: "connected",
    sync: "ready",
    labels: "ready",
    requestTimeoutMs: 1000,
    levels,
    extended: levels > 16,
    knownSourceCount: sources.length,
    knownDestinationCount: destinations.length,
    knownCrosspointCount,
    sources: {
      resource: "sources",
      version,
      labelRevision: 1,
      entries: sources,
      nextAfterAddress: null,
      totalCount: sources.length,
    },
    destinations: {
      resource: "destinations",
      version,
      labelRevision: 1,
      entries: destinations,
      nextAfterAddress: null,
      totalCount: destinations.length,
    },
  });

  // Stage CAM 3 onto PVW so Matrix displays an amber staged crosspoint + hollow leaving ring,
  // and Destinations displays a staged amber cell ready for Take.
  const withStaged = stageMapping(
    base,
    { source: 3, destination: 2, levels: allLevels },
    () => SAMPLE_MAPPING_ID,
    true,
  );
  return selectSource(withStaged, 1);
}

/** Read-only RouterConnection wrapper around sample state: every mutation/command is a no-op. */
export function createTourSampleRouterConnection(
  sampleState: RouterState,
): RouterConnection {
  return {
    state: sampleState,
    status: "ready",
    reconnect: () => undefined,
    loadSourcePage: () => Promise.resolve(),
    loadDestinationPage: () => Promise.resolve(),
    selectSource: () => undefined,
    selectDestination: () => undefined,
    clearSelection: () => undefined,
    stageMapping: () => undefined,
    changeStagedRoutes: () => "unchanged",
    replaceStagedSource: () => undefined,
    rebaseMapping: () => undefined,
    removeStagedMapping: () => undefined,
    clearStaged: () => undefined,
    submitTake: () => Promise.resolve(),
    sendRoutes: () => Promise.resolve(null),
    refreshSelectedDestinations: () => undefined,
  };
}

/** Sample destination locks for Evertz Quartz when no live locks are reported. */
export function createTourSampleDestinationLocks(
  connection: ConnectionView,
): readonly { readonly destination: number; readonly owner: number }[] | undefined {
  if (connection.type !== "evertz-quartz") return undefined;
  if (connection.destinationLocks && connection.destinationLocks.length > 0) {
    return connection.destinationLocks;
  }
  return [{ destination: 9, owner: 3 }];
}

/** Sample Button Matrix routing groups shown during the tour when 0 real groups exist. */
export function createTourSampleGroups(): ButtonMatrixSettingsRow["groups"] {
  return [
    { id: "tour-sample-group-1", name: "Program", automaticTake: true },
    { id: "tour-sample-group-2", name: "Preview", automaticTake: false },
  ];
}

/** Sample fallback Button Matrix context row when group settings haven't loaded or have 0 contexts. */
export function createTourSampleGroupRow(
  connection: ConnectionView,
): ButtonMatrixSettingsRow {
  return {
    contextId: `tour-sample:${connection.connectionId}`,
    name: connection.name || "Router",
    automaticTake: true,
    groups: createTourSampleGroups(),
  };
}

function makeSampleSalvo(
  id: string,
  name: string,
  entries: readonly { readonly destination: number; readonly source: number }[],
  levels: readonly number[],
): Salvo {
  return {
    id,
    name,
    rows: entries.map(({ destination, source }, index) => ({
      id: `${id}-row-${String(index + 1)}`,
      destination,
      routes: levels.map((level) => ({ level, source })),
    })),
  };
}

function createSampleRouterOwnSalvos(
  connection: ConnectionView,
): RouterOwnSalvos | null {
  if (connection.type === "aja-kumo") {
    const named: Record<number, string> = {
      1: "Show Open",
      2: "Commercial Break",
      3: "Bars & Tone",
    };
    const salvos: RouterOwnSalvo[] = Array.from({ length: 8 }, (_, index) => {
      const number = index + 1;
      return { number, name: named[number] ?? `Salvo ${String(number)}` };
    });
    return { label: "AJA salvos", salvos };
  }
  if (connection.type === "evertz-quartz") {
    const named: Record<number, string> = {
      1: "Show Open",
      2: "Commercial Break",
      3: "Bars & Tone",
    };
    const salvos: RouterOwnSalvo[] = Array.from({ length: 32 }, (_, index) => {
      const number = index + 1;
      return { number, name: named[number] ?? `Salvo ${String(number)}` };
    });
    return { label: "Quartz salvos", keeps: true, salvos };
  }
  return null;
}

/** True when Hubble salvos are empty or have no configured route rows yet. */
export function needsTourSampleHubbleSalvos(view: SalvoView): boolean {
  if (!view.loaded || view.document.salvos.length === 0) return true;
  return view.document.salvos.every((salvo) => salvoMappings(salvo).length === 0);
}

/**
 * Merges real salvos with read-only tour sample salvos whenever Hubble salvos or built-in router
 * salvos (AJA KUMO 1–8 / Evertz Quartz 1–32 + Also on router) are empty or unavailable.
 */
export function resolveTourSalvosView(
  connection: ConnectionView,
  levelsCount: number,
  realView: SalvoView,
): {
  readonly view: SalvoView;
  readonly usingSampleHubble: boolean;
  readonly usingSampleRouter: boolean;
} {
  const levels = Array.from(
    { length: Math.max(1, levelsCount) },
    (_, index) => index + 1,
  );
  const usingSampleHubble = needsTourSampleHubbleSalvos(realView);
  const fallbackRouter = createSampleRouterOwnSalvos(connection);
  const usingSampleRouter =
    fallbackRouter !== null &&
    (!realView.router ||
      realView.router.salvos.length === 0 ||
      (fallbackRouter.keeps === true && realView.router.keeps !== true));

  let document: SalvoDocument = realView.document;
  if (usingSampleHubble) {
    const showOpen = makeSampleSalvo(
      "tour-sample-salvo-1",
      "Show Open",
      [
        { destination: 1, source: 1 }, // PGM <- CAM 1 (matches on-air)
        { destination: 2, source: 3 }, // PVW <- CAM 3 (differs from on-air CAM 2)
        { destination: 3, source: 5 }, // AUX 1 <- GFX 1 (matches on-air)
        { destination: 5, source: 2 }, // MV 1 <- CAM 2 (differs from on-air CAM 4)
        { destination: 7, source: 7 }, // REC 1 <- DDR 1 (differs from on-air CAM 1)
      ],
      levels,
    );
    const commercialBreak = makeSampleSalvo(
      "tour-sample-salvo-2",
      "Commercial Break",
      [
        { destination: 1, source: 7 }, // PGM <- DDR 1
        { destination: 2, source: 5 }, // PVW <- GFX 1
        { destination: 3, source: 11 }, // AUX 1 <- BARS
        { destination: 7, source: 7 }, // REC 1 <- DDR 1
      ],
      levels,
    );
    document = {
      salvos: [showOpen, commercialBreak],
      ...(connection.type === "evertz-quartz"
        ? {
            onRouter: [
              {
                salvoId: showOpen.id,
                routerSalvo: 1,
                routes: salvoRoutesKey(showOpen),
              },
            ],
          }
        : {}),
    };
  }

  return {
    view: {
      loaded: true,
      document,
      saving: false,
      router: usingSampleRouter ? fallbackRouter : realView.router,
    },
    usingSampleHubble,
    usingSampleRouter,
  };
}

function namesLayoutForConnection(connection: ConnectionView): RouterNameLayout {
  switch (connection.type) {
    case "aja-kumo":
      return "two-lines";
    case "blackmagic-videohub":
    case "evertz-quartz":
      return "name";
    default:
      return "name-description";
  }
}

function toSampleNameEntries(
  defs: readonly SampleEndpointDef[],
  layout: RouterNameLayout,
): readonly RouterNameEntry[] {
  return defs.map(({ address, name, description, line1, line2 }): RouterNameEntry => {
    if (layout === "two-lines") {
      return {
        address,
        name: `${line1} ${line2}`.trim(),
        description: "",
        line1,
        line2,
      };
    }
    if (layout === "name") {
      return { address, name, description: "" };
    }
    return { address, name, description };
  });
}

/** True when real router names haven't loaded, failed, or have no populated entries. */
export function needsTourSampleNames(view: NamesView): boolean {
  if (!view.loaded || view.failure !== null) return true;
  if (view.sources.length === 0 || view.destinations.length === 0) return true;
  return false;
}

/** Builds a realistic read-only NamesView matching the router brand's columns (Ross, KUMO, Videohub, Quartz). */
export function createTourSampleNamesView(connection: ConnectionView): NamesView {
  const layout = namesLayoutForConnection(connection);
  const routerName =
    connection.name.trim() ||
    (connection.type === "aja-kumo"
      ? "AJA KUMO"
      : connection.type === "blackmagic-videohub"
        ? "Blackmagic Videohub"
        : connection.type === "evertz-quartz"
          ? "Evertz Quartz"
          : "Ross Ultrix");
  return {
    loaded: true,
    failure: null,
    sources: toSampleNameEntries(TOUR_SAMPLE_SOURCES, layout),
    destinations: toSampleNameEntries(TOUR_SAMPLE_DESTINATIONS, layout),
    layout,
    router: routerName,
    blocked:
      connection.type === "evertz-quartz"
        ? "Sample data · Quartz names are read-only"
        : "Sample data shown during Setup tour",
    staged: new Map(),
    refused: new Map(),
    sendFailure: null,
    changedCount: 0,
    sending: false,
  };
}
