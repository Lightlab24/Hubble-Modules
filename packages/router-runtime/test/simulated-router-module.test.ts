import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import {
  ModuleManifestSchema,
  moduleFieldDefault,
  moduleFieldVisible,
  validateModuleFields,
  type ModuleContext,
  type ModuleDocumentRequest,
  type ModuleExchange,
  type ModuleHostServices,
  type ModuleValues,
} from "@hubble/module-sdk";
import { ModuleDataAssembler } from "@hubble/module-contracts/observations";
import { actionSchemas as ajaActions } from "../../../modules/aja-kumo/src/actions.js";
import { AjaKumoConnectionManager } from "../../../modules/aja-kumo/src/aja-kumo-connection-manager.js";
import { ConnectionDefinitionSchema as ajaConnection } from "../../../modules/aja-kumo/src/config.js";
import aja from "../../../modules/aja-kumo/src/manifest.js";
import { actionSchemas as blackmagicActions } from "../../../modules/blackmagic-videohub/src/actions.js";
import { BlackmagicVideohubConnectionManager } from "../../../modules/blackmagic-videohub/src/blackmagic-videohub-connection-manager.js";
import { ConnectionDefinitionSchema as blackmagicConnection } from "../../../modules/blackmagic-videohub/src/config.js";
import blackmagic from "../../../modules/blackmagic-videohub/src/manifest.js";
import { actionSchemas as evertzActions } from "../../../modules/evertz-quartz/src/actions.js";
import { ConnectionDefinitionSchema as evertzConnection } from "../../../modules/evertz-quartz/src/config.js";
import { EvertzQuartzConnectionManager } from "../../../modules/evertz-quartz/src/evertz-quartz-connection-manager.js";
import evertz from "../../../modules/evertz-quartz/src/manifest.js";
import { actionSchemas as rossActions } from "../../../modules/ross-ultrix-ogp/src/actions.js";
import { ConnectionDefinitionSchema as rossConnection } from "../../../modules/ross-ultrix-ogp/src/config.js";
import { RossUltrixOgpConnectionManager } from "../../../modules/ross-ultrix-ogp/src/ross-ultrix-ogp-connection-manager.js";
import ross from "../../../modules/ross-ultrix-ogp/src/manifest.js";
import type { RouterConnectionManagerContract } from "../src/connection-contract.js";
import { routerSettings } from "../src/manifest.js";
import { routerLabels } from "../src/matrix.js";
import { routerModule } from "../src/module.js";

const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const routers = [
  [
    "aja-kumo",
    aja,
    { connection: ajaConnection, actions: ajaActions },
    () => new AjaKumoConnectionManager(),
  ],
  [
    "blackmagic-videohub",
    blackmagic,
    { connection: blackmagicConnection, actions: blackmagicActions },
    () => new BlackmagicVideohubConnectionManager(),
  ],
  [
    "evertz-quartz",
    evertz,
    { connection: evertzConnection, actions: evertzActions },
    () => new EvertzQuartzConnectionManager(),
  ],
  [
    "ross-ultrix-ogp",
    ross,
    { connection: rossConnection, actions: rossActions },
    () => new RossUltrixOgpConnectionManager(),
  ],
] as const;
type Router = (typeof routers)[number];

const defaults = (type: Router[0]): ModuleValues =>
  Object.fromEntries(
    routerSettings(type).map((field) => [field.id, moduleFieldDefault(field)]),
  ) as ModuleValues;

const deviceFields = (type: Router[0]) => [
  "host",
  "port",
  "requestTimeoutMs",
  "reconnectDelayMs",
  ...(type === "aja-kumo" ? ["password"] : []),
  ...(type === "evertz-quartz" ? ["refreshIntervalSeconds"] : []),
];

it.each(routers)(
  "%s offers Simulated first and hides the device address and timing while it is on",
  (type, source) => {
    const settings = routerSettings(type);
    expect(settings[0]).toEqual({
      id: "simulated",
      label: "Simulated",
      type: "boolean",
      default: false,
      required: false,
      description: `Runs a stand-in ${routerLabels[type]} inside Hubble. Nothing goes on the network. Buttons route it and tally lights as on a real router.`,
    });
    const simulated = { ...defaults(type), simulated: true };
    const real = { ...defaults(type), simulated: false };
    for (const field of settings) {
      const hidden = deviceFields(type).includes(field.id);
      expect(moduleFieldVisible(field, simulated), field.id).toBe(!hidden);
      expect(moduleFieldVisible(field, real), field.id).toBe(true);
    }
    // Sources, Destinations, Levels and the Quartz level system size the simulated router.
    const visible = settings
      .filter((field) => moduleFieldVisible(field, simulated))
      .map(({ id }) => id);
    expect(visible).toEqual(
      expect.arrayContaining(["simulated", "sourceLimit", "destinationLimit"]),
    );
    if (type === "evertz-quartz" || type === "ross-ultrix-ogp")
      expect(visible).toContain("levels");
    if (type === "evertz-quartz") expect(visible).toContain("levelSystem");

    // The host checks settings with the same rule: a hidden Host isn't required.
    expect(() =>
      validateModuleFields(settings, { ...defaults(type), simulated: true }),
    ).not.toThrow();
    expect(() =>
      validateModuleFields(settings, { ...defaults(type), simulated: false }),
    ).toThrow("Enter the router hostname or IP address");
    const { simulated: _omitted, ...saved } = defaults(type);
    expect(() => validateModuleFields(settings, saved)).toThrow(
      "Enter the router hostname or IP address",
    );
    expect(() =>
      validateModuleFields(settings, { ...saved, host: "10.0.0.1" }),
    ).not.toThrow();

    // The published manifest still validates, and visibility rules stay within module-fields-v2.
    const manifest = ModuleManifestSchema.parse({
      ...source,
      id: `hubble-${type}`,
      name: type,
      version: "1.1.3",
      entry: "module.mjs",
      files: [
        "module.mjs",
        "ui/index.html",
        "ui/settings.html",
        "ui/app.js",
        ...(type === "ross-ultrix-ogp" ? ["ui/logo.svg"] : []),
      ],
    });
    expect(manifest.settings?.[0]?.id).toBe("simulated");
    expect(
      "minimumVersion" in manifest.host ? manifest.host.requiredFeatures : [],
    ).toContain("module-fields-v2");
  },
);

async function startedSimulatedRouter(
  type: Router[0],
  source: Router[1],
  schemas: Router[2],
  createManager: () => RouterConnectionManagerContract,
) {
  const manifest = ModuleManifestSchema.parse({
    ...source,
    id: `hubble-${type}`,
    name: type,
    version: "1.1.3",
    entry: "module.mjs",
    files: [
      "module.mjs",
      "ui/index.html",
      "ui/settings.html",
      "ui/app.js",
      ...(type === "ross-ultrix-ogp" ? ["ui/logo.svg"] : []),
    ],
  });
  const scope = {
    kind: "connection" as const,
    workspaceId: randomUUID(),
    connectionId: randomUUID(),
  };
  const services = {
    request: async (
      service: string,
      _version: number,
      raw: unknown,
      signal?: AbortSignal,
    ) => {
      if ((raw as ModuleDocumentRequest).method === "watch")
        return new Promise((_resolve, reject) => {
          signal?.addEventListener(
            "abort",
            () => reject(new Error("Cancelled")),
            { once: true },
          );
        });
      if (service === "contexts")
        return { revision: "a".repeat(64), contexts: [] };
      return {
        status: "document",
        document: {
          workspaceId: scope.workspaceId,
          owner: {
            kind: "connection",
            connectionId: scope.connectionId,
            moduleId: manifest.id,
          },
          id: "routing-groups",
          version: 1,
          revision: null,
          value: { contexts: [] },
          canUndo: false,
          canRedo: false,
        },
      };
    },
  } as unknown as ModuleHostServices;
  const runtimeDirectory = await mkdtemp(
    path.join(tmpdir(), "router-simulated-"),
  );
  cleanups.push(() => rm(runtimeDirectory, { recursive: true, force: true }));
  const publishState = vi.fn();
  const publishEvent = vi.fn();
  const publishData = vi.fn(
    async (_id: string, _version: number, value: unknown) => value,
  );
  const context: ModuleContext = {
    connectionEnabled: true,
    runtimeDirectory,
    scope,
    instanceId: randomUUID(),
    // As Hubble saves a new simulated connection: every default, Simulated on, Host left empty.
    settings: { ...defaults(type), simulated: true },
    services,
    modules: { publish: publishData } as unknown as ModuleExchange,
    log: vi.fn(),
    publishFeedback: vi.fn(),
    publishState,
    publishEvent,
  };
  const instance = routerModule(
    type,
    createManager,
    schemas as Parameters<typeof routerModule>[2],
  ).createInstance(context);
  cleanups.push(async () => instance.dispose());
  await instance.start();
  return { instance, publishState, publishEvent, publishData, scope };
}

const execution = () => ({
  executionId: randomUUID(),
  signal: new AbortController().signal,
  gesture: "press" as const,
  wrap: false,
  log: vi.fn(),
});

it.each(routers)(
  "%s with Simulated on reports Simulated, routes and confirms through the whole module",
  async (type, source, schemas, createManager) => {
    const { instance, publishState, publishEvent } =
      await startedSimulatedRouter(type, source, schemas, createManager);

    // Ready once connected, marked simulated for Hubble's status.
    await vi.waitFor(() =>
      expect(publishState).toHaveBeenLastCalledWith(
        expect.objectContaining({
          phase: "ready",
          message: null,
          values: expect.objectContaining({ simulated: true }),
        }),
      ),
    );
    expect(
      instance.queryData?.(
        { id: "router", version: 1, input: null },
        { signal: new AbortController().signal },
      ),
    ).toMatchObject({ ready: true });

    // The Router page learns it is simulated, with the size the settings give.
    const page = (await instance.call!(
      "page.routing",
      { sectionId: "router", commandId: "settings", value: null },
      execution(),
    )) as { connection: Record<string, unknown> };
    expect(page.connection).toMatchObject({
      simulated: true,
      host: "",
      status: "connected",
    });

    // A watched destination follows a route made by a button's action.
    const id = randomUUID();
    await instance.call!(
      "watch",
      { id, destination: 2, levels: [1] },
      execution(),
    );
    await expect(
      instance.execute(
        "route",
        { source: 3, destination: 2, level: 1 },
        execution(),
      ),
    ).resolves.toMatchObject({ status: "success" });
    await vi.waitFor(() => {
      const assembler = new ModuleDataAssembler();
      const watches = publishEvent.mock.calls
        .filter(([channel]) => channel === "router.watch")
        .flatMap(([, chunk]) => {
          const result = assembler.accept(chunk);
          return result.complete ? [result.value] : [];
        }) as {
        id: string;
        snapshot: { phase: string; sourcesByLevel: Map<number, number> };
      }[];
      expect(watches.at(-1)).toMatchObject({
        id,
        snapshot: { phase: "ready", sourcesByLevel: new Map([[1, 3]]) },
      });
    });
  },
);

// Dec 2026: TSL Tally checks that a route it asked for was made. Each router tells its peers when
// a crosspoint changes (`routes` v1, a small signal) and answers for just the outputs they ask.
it.each(routers)(
  "%s reports what is on an output after a route, and signals each change",
  async (type, source, schemas, createManager) => {
    const { instance, publishData } = await startedSimulatedRouter(
      type,
      source,
      schemas,
      createManager,
    );
    const signals = () =>
      publishData.mock.calls
        .filter(([id, version]) => id === "routes" && version === 1)
        .map(([, , value]) => value as { ready: boolean; revision: number });
    const signal = new AbortController().signal;
    const ask = () =>
      instance.queryData?.(
        {
          id: "routes",
          version: 1,
          input: { targets: [{ destination: 2, level: 1 }] },
        },
        { signal },
      ) as {
        ready: boolean;
        revision: number;
        routes: { destination: number; level: number; source: number | null }[];
      };
    await vi.waitFor(() => expect(ask().ready).toBe(true));
    const before = ask();
    await expect(
      instance.execute(
        "route",
        { source: 4, destination: 2, level: 1 },
        execution(),
      ),
    ).resolves.toMatchObject({ status: "success" });
    await vi.waitFor(() =>
      expect(ask().routes).toEqual([{ destination: 2, level: 1, source: 4 }]),
    );
    expect(ask().revision).toBeGreaterThan(before.revision);
    // Peers heard of the change: the newest signal is ready and carries the answer's revision.
    await vi.waitFor(() =>
      expect(signals().at(-1)).toEqual({
        ready: true,
        revision: ask().revision,
      }),
    );
    expect(signals().every((value) => Object.keys(value).length === 2)).toBe(
      true,
    );
  },
);

it("publishes routes as a change signal, never the table, and only when something changed", async () => {
  vi.useFakeTimers();
  try {
    const { createRoutesPublisher } = await import("../src/route-report.js");
    const sent: unknown[] = [];
    let ready = true;
    const publisher = createRoutesPublisher(
      (value) => sent.push(value),
      () => ready,
    );
    publisher.checkReady();
    await vi.advanceTimersByTimeAsync(30);
    expect(sent).toEqual([{ ready: true, revision: 1 }]);
    // A salvo or a full read on a big router: four thousand crosspoints, one small signal.
    for (let index = 0; index < 4000; index++) publisher.changed();
    await vi.advanceTimersByTimeAsync(30);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual({ ready: true, revision: 4001 });
    expect(JSON.stringify(sent[1]).length).toBeLessThan(40);
    // A state change that leaves readiness alone sends nothing; a flip does.
    publisher.checkReady();
    await vi.advanceTimersByTimeAsync(30);
    expect(sent).toHaveLength(2);
    ready = false;
    publisher.checkReady();
    await vi.advanceTimersByTimeAsync(30);
    expect(sent.at(-1)).toEqual({ ready: false, revision: 4002 });
    // Quiet: no timer runs.
    expect(vi.getTimerCount()).toBe(0);
    publisher.changed();
    publisher.close();
    await vi.advanceTimersByTimeAsync(30);
    expect(sent).toHaveLength(3);
  } finally {
    vi.useRealTimers();
  }
});

it("answers only the outputs asked for, at most 512, and nothing for a router that can't read routes", async () => {
  const { routesReport } = await import("../src/route-report.js");
  const sources = new Map([["7:1", 12]]);
  const manager = {
    routeSource: (_id: string, destination: number, level: number) =>
      sources.get(`${destination}:${level}`) ?? null,
  } as unknown as RouterConnectionManagerContract;
  expect(
    routesReport(manager, "c", true, 3, {
      targets: [
        { destination: 7, level: 1 },
        { destination: 8, level: 1 },
      ],
    }),
  ).toEqual({
    ready: true,
    revision: 3,
    routes: [
      { destination: 7, level: 1, source: 12 },
      { destination: 8, level: 1, source: null },
    ],
  });
  // Not connected: what it last said may be stale, so it says nothing.
  expect(
    routesReport(manager, "c", false, 3, {
      targets: [{ destination: 7, level: 1 }],
    }),
  ).toMatchObject({ ready: false, routes: [{ source: null }] });
  const tooMany = Array.from({ length: 513 }, (_, index) => ({
    destination: index + 1,
    level: 1,
  }));
  expect(() =>
    routesReport(manager, "c", true, 3, { targets: tooMany }),
  ).toThrow();
  expect(() =>
    routesReport({} as RouterConnectionManagerContract, "c", true, 3, {
      targets: [],
    }),
  ).toThrow("can't report its routes");
});

it.each(routers)(
  "%s declares routes v1 for its peers to read",
  (_type, source) => {
    expect(source.exchange?.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "routes", version: 1, query: true }),
        expect.objectContaining({ id: "router", version: 1 }),
      ]),
    );
  },
);
