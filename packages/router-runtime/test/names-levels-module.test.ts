import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import {
  moduleFieldDefault,
  type ModuleContext,
  type ModuleDocumentRequest,
  type ModuleExchange,
  type ModuleHostServices,
  type ModuleValues,
} from "@hubble/module-sdk";
import { actionSchemas as ajaActions } from "../../../modules/aja-kumo/src/actions.js";
import { AjaKumoConnectionManager } from "../../../modules/aja-kumo/src/aja-kumo-connection-manager.js";
import { ConnectionDefinitionSchema as ajaConnection } from "../../../modules/aja-kumo/src/config.js";
import { actionSchemas as blackmagicActions } from "../../../modules/blackmagic-videohub/src/actions.js";
import { BlackmagicVideohubConnectionManager } from "../../../modules/blackmagic-videohub/src/blackmagic-videohub-connection-manager.js";
import { ConnectionDefinitionSchema as blackmagicConnection } from "../../../modules/blackmagic-videohub/src/config.js";
import { actionSchemas as evertzActions } from "../../../modules/evertz-quartz/src/actions.js";
import { ConnectionDefinitionSchema as evertzConnection } from "../../../modules/evertz-quartz/src/config.js";
import {
  EvertzQuartzConnectionManager,
  QUARTZ_NAMES_READ_ONLY,
} from "../../../modules/evertz-quartz/src/evertz-quartz-connection-manager.js";
import { actionSchemas as rossActions } from "../../../modules/ross-ultrix-ogp/src/actions.js";
import { ConnectionDefinitionSchema as rossConnection } from "../../../modules/ross-ultrix-ogp/src/config.js";
import { RossUltrixOgpConnectionManager } from "../../../modules/ross-ultrix-ogp/src/ross-ultrix-ogp-connection-manager.js";
import { LevelNamesStore, levelName } from "../src/frontend/level-names-client.js";
import { NamesModel, stagedKey } from "../src/frontend/names-client.js";
import { createRouterPageApi } from "../src/frontend/page-client.js";
import { routerSettings } from "../src/manifest.js";
import { routerModule } from "../src/module.js";
import { singleLevelNamesService } from "../src/single-level-names.js";
import type { RouterNameChange } from "../src/router-names.js";
import { cleanups, documentStore } from "./ross-module-harness.js";

/*
 * The Names tab on every router, and Hubble's level names, with each real module on its own
 * simulator as Hubble runs it. Nothing reaches a router. KUMO and Videohub renaming has been
 * tried on the simulators only.
 */

type RouterType = "aja-kumo" | "blackmagic-videohub" | "evertz-quartz" | "ross-ultrix-ogp";

const MODULES = {
  "aja-kumo": [() => new AjaKumoConnectionManager(), ajaConnection, ajaActions],
  "blackmagic-videohub": [
    () => new BlackmagicVideohubConnectionManager(),
    blackmagicConnection,
    blackmagicActions,
  ],
  "evertz-quartz": [() => new EvertzQuartzConnectionManager(), evertzConnection, evertzActions],
  "ross-ultrix-ogp": [() => new RossUltrixOgpConnectionManager(), rossConnection, rossActions],
} as const;

async function startRouter(type: RouterType) {
  const scope = { kind: "connection" as const, workspaceId: randomUUID(), connectionId: randomUUID() };
  const reference = {
    kind: "hubble-context-reference",
    formatVersion: 1,
    workspaceId: scope.workspaceId,
    connectionId: scope.connectionId,
    contextId: randomUUID(),
    unresolved: false,
  };
  const store = documentStore({
    "routing-groups": {
      contexts: [{ reference, automaticTake: true, groups: [], groupAliases: {} }],
    },
    "router-view": {},
    "router-salvos": { salvos: [] },
    "router-level-names": { levels: [] },
  });
  let failWrites = false;
  const services = {
    request: async (service: string, _version: number, raw: unknown, signal?: AbortSignal) => {
      const input = raw as ModuleDocumentRequest;
      if (service === "contexts")
        return input.method === "watch"
          ? new Promise<never>((_resolve, reject) =>
              signal?.addEventListener("abort", () => reject(new Error("Cancelled"))),
            )
          : {
              revision: "a".repeat(64),
              contexts: [{ name: "Router", reference: structuredClone(reference) }],
            };
      if (input.method === "write" && failWrites)
        throw new Error("The workspace refused this save.");
      return store.request(input, signal);
    },
  } as unknown as ModuleHostServices;
  const runtimeDirectory = await mkdtemp(path.join(tmpdir(), "router-names-"));
  cleanups.push(() => rm(runtimeDirectory, { recursive: true, force: true }));
  let latest: unknown;
  const multiLevel = type === "evertz-quartz" || type === "ross-ultrix-ogp";
  const context: ModuleContext = {
    connectionEnabled: true,
    runtimeDirectory,
    scope,
    instanceId: randomUUID(),
    settings: {
      ...(Object.fromEntries(
        routerSettings(type).map((field) => [field.id, moduleFieldDefault(field)]),
      ) as ModuleValues),
      name: "Flypack",
      simulated: true,
      sourceLimit: 16,
      destinationLimit: 16,
      ...(multiLevel ? { levels: 4 } : {}),
    },
    services,
    modules: {
      publish: vi.fn(async (_id: string, _version: number, value: unknown) => value),
    } as unknown as ModuleExchange,
    log: vi.fn(),
    publishFeedback: vi.fn(),
    publishState: (state) => {
      latest = state;
    },
    publishEvent: vi.fn(),
  };
  const [manager, connection, actions] = MODULES[type];
  const routerManager = manager();
  const instance = routerModule(type, () => routerManager, {
    connection,
    actions,
  } as Parameters<typeof routerModule>[2]).createInstance(context);
  cleanups.push(() => instance.dispose());
  await instance.start();
  await vi.waitFor(() => expect(latest).toMatchObject({ phase: "ready" }), { timeout: 5000 });
  const call = (commandId: string, value: unknown = null) =>
    instance.call!("page.routing", { sectionId: "router", commandId, value } as never, {
      signal: new AbortController().signal,
      log: vi.fn(),
    });
  /** The names Patch, the Spreadsheet and keys show. */
  const labels = (resource: "sources" | "destinations", limit = 4) => {
    const query = { afterAddress: null, limit, search: null };
    const page =
      resource === "sources"
        ? routerManager.queryRouteSources(scope.connectionId, query as never)
        : routerManager.queryRouteDestinations(scope.connectionId, {
            ...query,
            source: null,
            levels: [],
          } as never);
    return page.entries.map(({ label }) => label);
  };
  return {
    call,
    labels,
    manager: routerManager,
    connectionId: scope.connectionId,
    store,
    failWrites: (value: boolean) => {
      failWrites = value;
    },
  };
}

type Router = Awaited<ReturnType<typeof startRouter>>;

/** A page's Names model, with a bridge that can hold a call until released. */
function openNames(router: Router) {
  const failures: string[] = [];
  const held = new Map<string, { wait: Promise<void>; release: () => void }>();
  const bridge = {
    call: async (commandId: string, value?: unknown) => {
      await held.get(commandId)?.wait;
      return router.call(commandId, value ?? null);
    },
  };
  const hold = (commandId: string) => {
    let release = () => {};
    const wait = new Promise<void>((resolve) => (release = resolve));
    held.set(commandId, { wait, release });
    return () => {
      held.delete(commandId);
      release();
    };
  };
  const levels = new LevelNamesStore();
  const page = new NamesModel(bridge as never, (message) => failures.push(message), levels);
  return { bridge, failures, hold, levels, page };
}

it.each([
  ["aja-kumo", "two-lines"],
  ["blackmagic-videohub", "name"],
  ["evertz-quartz", "name"],
  ["ross-ultrix-ogp", "name-description"],
] as const)("%s has a Names tab, with the router's name for the last line", async (type, layout) => {
  const router = await startRouter(type);
  expect(await router.call("settings")).toMatchObject({ names: true });
  await router.call("set-tab", "names");
  expect(await router.call("settings")).toMatchObject({ tab: "names" });
  const { page } = openNames(router);
  await page.load();
  expect(page.view()).toMatchObject({ loaded: true, layout, router: "Flypack" });
  expect(page.view().sources).toHaveLength(16);
});

it("KUMO: shows both lines and the joined name, and renames on the router when asked", async () => {
  const router = await startRouter("aja-kumo");
  const { page, failures } = openNames(router);
  await page.load();
  expect(page.view().sources[2]).toEqual({
    address: 3,
    name: "Source 3",
    description: "",
    line1: "Source 3",
    line2: "",
  });
  page.stage([
    { kind: "source", address: 3, field: "line1", value: "CAM 3" },
    { kind: "source", address: 3, field: "line2", value: "JIB ARM" },
    { kind: "destination", address: 5, field: "line2", value: "SUITE 1" },
  ]);
  // Not sent: shown at once, nothing on the router or its keys.
  expect(page.view().changedCount).toBe(2);
  expect(router.labels("sources")[2]).toBe("Source 3");
  await page.send();
  expect(failures).toEqual([]);
  expect(page.view().changedCount).toBe(0);
  expect(page.view().sources[2]).toMatchObject({
    name: "CAM 3 JIB ARM",
    line1: "CAM 3",
    line2: "JIB ARM",
  });
  // Keys and lists have the joined names at once: the client publishes them itself.
  expect(router.labels("sources")[2]).toBe("CAM 3 JIB ARM");
  expect(router.labels("destinations", 8)[4]).toBe("Dest 5 SUITE 1");
});

it("KUMO: a line longer than the KUMO takes, or a name with no words, keeps what was typed and says why", async () => {
  const router = await startRouter("aja-kumo");
  const { page, failures } = openNames(router);
  await page.load();
  page.stage([{ kind: "source", address: 1, field: "line1", value: "TOO LONG 9" }]);
  expect(page.view().refused.get(stagedKey("source", 1, "line1"))).toEqual({
    value: "TOO LONG 9",
    reason: "A KUMO line is 8 characters at most",
  });
  page.stage([{ kind: "source", address: 2, field: "line1", value: "" }]);
  expect(page.view().refused.get(stagedKey("source", 2, "line1"))?.reason).toBe(
    "A name needs Line 1 or Line 2",
  );
  expect(page.view().changedCount).toBe(0);
  expect(failures).toEqual([]);
  // The module refuses them too, whatever a page sends.
  await expect(
    router.call("rename-names", [
      { kind: "source", address: 1, expectedName: "Source 1", line1: "TOO LONG 9" },
    ]),
  ).rejects.toThrow("Source 1: the AJA KUMO takes 8 characters at most");
  await expect(
    router.call("rename-names", [
      { kind: "source", address: 1, expectedName: "Source 1", line1: "", line2: "" },
    ]),
  ).rejects.toThrow("a name needs Line 1 or Line 2");
});

it("KUMO: a second edit made while Rename on router is on its way stays typed", async () => {
  const router = await startRouter("aja-kumo");
  const { page, hold } = openNames(router);
  await page.load();
  const release = hold("rename-names");
  page.stage([{ kind: "source", address: 1, field: "line2", value: "A7S III" }]);
  const sending = page.send();
  expect(page.view().sending).toBe(true);
  page.stage([{ kind: "source", address: 2, field: "line2", value: "FX6" }]);
  expect(page.view().changedCount).toBe(2);
  release();
  await sending;
  await vi.waitFor(() => expect(page.view().sources[0]!.line2).toBe("A7S III"));
  expect(page.view().changedCount).toBe(1);
  expect(page.view().staged.get(stagedKey("source", 2, "line2"))).toBe("FX6");
  expect(router.labels("sources").slice(0, 2)).toEqual(["Source 1 A7S III", "Source 2"]);
});

it("Videohub: renames a label, and refuses an empty one in the cell", async () => {
  const router = await startRouter("blackmagic-videohub");
  const { page, failures } = openNames(router);
  await page.load();
  expect(page.view().destinations[0]!.name).toBe("Output 1");
  page.stage([
    { kind: "destination", address: 1, field: "name", value: "PGM OUT" },
    { kind: "source", address: 4, field: "name", value: " " },
  ]);
  expect(page.view().changedCount).toBe(1);
  expect(page.view().refused.get(stagedKey("source", 4, "name"))?.reason).toBe(
    "A name can't be empty",
  );
  await page.send();
  expect(failures).toEqual([]);
  expect(page.view().destinations[0]!.name).toBe("PGM OUT");
  expect(router.labels("destinations")[0]).toBe("PGM OUT");
});

it("a rename that fails keeps every typed value, says the reason with no toast, and keeps what went", async () => {
  // A KUMO takes renames one at a time: one it refuses part way leaves the ones before it.
  const entries = {
    sources: [1, 2, 3].map((address) => ({
      address,
      name: `Source ${String(address)}`,
      description: "",
      line1: `Source ${String(address)}`,
      line2: "",
    })),
    destinations: [],
  };
  const client = {
    // A copy, as a client's read is: the page sees a change only when it reads again.
    nameEntries: () => ({ sources: entries.sources.map((entry) => ({ ...entry })), destinations: [] }),
    refreshNames: () => Promise.resolve(),
    writeNames: async (changes: readonly RouterNameChange[]) => {
      for (const change of changes) {
        if (change.address === 2) throw new Error("The KUMO refused Line 2 of Source 2: HTTP 406");
        const row = entries.sources[change.address - 1]!;
        entries.sources[change.address - 1] = {
          ...row,
          line2: change.line2 ?? row.line2,
          name: `${row.line1} ${change.line2 ?? ""}`.trim(),
        };
      }
    },
  };
  const service = singleLevelNamesService(client, {
    layout: "two-lines",
    maxLength: 8,
    product: "AJA KUMO",
  });
  const bridge = {
    call: async (commandId: string, value: unknown) => {
      if (commandId === "names") return { ...(await service.read()), router: "Flypack" };
      if (commandId === "rename-names") return service.rename(value as RouterNameChange[]);
      if (commandId === "level-names") return { count: 1, levels: [] };
      throw new Error(commandId);
    },
  };
  const failures: string[] = [];
  const page = new NamesModel(bridge as never, (text) => failures.push(text), new LevelNamesStore());
  await page.load();
  page.stage([
    { kind: "source", address: 1, field: "line2", value: "A" },
    { kind: "source", address: 2, field: "line2", value: "B" },
  ]);
  await page.send();
  expect(failures).toEqual([]);
  await vi.waitFor(() => expect(page.view().sources[0]!.line2).toBe("A"));
  // Source 1 went; Source 2 is still typed and says why.
  expect(page.view().changedCount).toBe(1);
  expect(page.view().staged.get(stagedKey("source", 2, "line2"))).toBe("B");
  expect(page.view().sendFailure).toEqual({
    reason: "The KUMO refused Line 2 of Source 2: HTTP 406",
    keys: new Set([stagedKey("source", 2, "line2")]),
  });
});

it("Quartz: shows its names to read, and says why they can't be changed", async () => {
  const router = await startRouter("evertz-quartz");
  const { page } = openNames(router);
  await page.load();
  expect(page.view().blocked).toBe(QUARTZ_NAMES_READ_ONLY);
  expect(page.view().sources[0]!.name).toBe("Source 1");
  await expect(
    router.call("rename-names", [
      { kind: "source", address: 1, expectedName: "Source 1", name: "CAM 1" },
    ]),
  ).rejects.toThrow(QUARTZ_NAMES_READ_ONLY);
  page.stage([{ kind: "source", address: 1, field: "name", value: "CAM 1" }]);
  await page.send();
  expect(page.view().sending).toBe(false);
  expect(router.labels("sources")[0]).toBe("Source 1");
});

it("Ross: names its levels in the workspace, shown at once and saved behind", async () => {
  const router = await startRouter("ross-ultrix-ogp");
  const { levels, hold, failures } = openNames(router);
  await levels.load();
  expect(levels.view()).toMatchObject({ loaded: true, count: 4 });
  // Until a level is named it reads as before.
  expect([levels.label(1), levels.label(1, "short")]).toEqual(["Level 1", "L1"]);

  const release = hold("edit-level-names");
  levels.edit([{ level: 1, field: "name", value: "Video" }]);
  levels.edit([{ level: 1, field: "short", value: "V" }]);
  // Both show before the first save has answered.
  expect([levels.label(1), levels.label(1, "short")]).toEqual(["Video", "V"]);
  expect(router.store.value("router-level-names")).toEqual({ levels: [] });
  release();
  await vi.waitFor(() => expect(levels.view().saving.size).toBe(0));
  expect(router.store.value("router-level-names")).toEqual({
    levels: [{ level: 1, name: "Video", short: "V" }],
  });
  expect([levels.label(1), levels.label(1, "short")]).toEqual(["Video", "V"]);
  // A level with only a name uses it where room is short.
  levels.edit([{ level: 2, field: "name", value: "Audio 1" }]);
  await vi.waitFor(() => expect(levels.view().saving.size).toBe(0));
  expect(levels.label(2, "short")).toBe("Audio 1");
  // Clearing a name reads as before again.
  levels.edit([{ level: 2, field: "name", value: "" }]);
  await vi.waitFor(() => expect(levels.view().saving.size).toBe(0));
  expect(levels.label(2)).toBe("Level 2");
  expect(failures).toEqual([]);
});

it("a level name the workspace refuses goes back, with the failure card, and a later edit stays", async () => {
  const router = await startRouter("evertz-quartz");
  const { levels, hold, failures } = openNames(router);
  await levels.load();
  expect(levels.view().count).toBe(4);
  levels.edit([{ level: 3, field: "name", value: "Audio" }]);
  await vi.waitFor(() => expect(levels.view().saving.size).toBe(0));

  router.failWrites(true);
  const release = hold("edit-level-names");
  levels.edit([{ level: 3, field: "name", value: "Wrong" }]);
  levels.edit([{ level: 4, field: "short", value: "TC" }]);
  expect([levels.label(3), levels.label(4, "short")]).toEqual(["Wrong", "TC"]);
  release();
  await vi.waitFor(() => expect(failures).toHaveLength(2));
  expect(failures[0]).toBe("Level names not saved: The workspace refused this save.");
  // Each failed edit took back only itself: level 3 reads as saved.
  expect(levels.label(3)).toBe("Audio");
  expect(levels.label(4, "short")).toBe("L4");

  // And with the workspace back, the next edit after a failure saves.
  router.failWrites(false);
  levels.edit([{ level: 4, field: "short", value: "TC" }]);
  await vi.waitFor(() => expect(levels.view().saving.size).toBe(0));
  expect(router.store.value("router-level-names")).toEqual({
    levels: [
      { level: 3, name: "Audio", short: "" },
      { level: 4, name: "", short: "TC" },
    ],
  });
  // Too long is refused before it is saved: it stays in its cell, red with why, and raises no
  // toast (RTR-20). The level still reads as before, and the next good value takes its place.
  const before = failures.length;
  levels.edit([{ level: 1, field: "short", value: "123456789" }]);
  expect(failures).toHaveLength(before);
  expect(levels.label(1, "short")).toBe("L1");
  expect(levels.view().refused.get("1:short")).toEqual({
    value: "123456789",
    reason: "A short name is 8 characters at most",
  });
  levels.edit([{ level: 1, field: "short", value: "V" }]);
  expect(levels.view().refused.size).toBe(0);
  await vi.waitFor(() => expect(levels.view().saving.size).toBe(0));
  expect(levels.label(1, "short")).toBe("V");
});

it("every open page follows a level named in another window", async () => {
  const router = await startRouter("ross-ultrix-ogp");
  const watcher = openNames(router);
  const api = createRouterPageApi(watcher.bridge as never, (_c, _g, _s, names) => {
    watcher.page.follow(names);
  });
  await api.connectRouterState(router.connectionId, () => {});
  cleanups.push(() => api.disconnectRouterState());
  await watcher.levels.load();

  const editor = openNames(router);
  await editor.levels.load();
  editor.levels.edit([{ level: 2, field: "short", value: "A1" }]);
  await vi.waitFor(() => expect(watcher.levels.label(2, "short")).toBe("A1"));
});

it("a router of one level has nothing to name, and the page's reader says L1", async () => {
  const router = await startRouter("blackmagic-videohub");
  expect(await router.call("level-names")).toEqual({ count: 1, levels: [] });
  await expect(
    router.call("edit-level-names", [{ level: 1, field: "name", value: "Video" }]),
  ).rejects.toThrow("This router has one level");
  // The page's shared reader, before any page has attached.
  expect([levelName(1), levelName(1, "short")]).toEqual(["Level 1", "L1"]);
});
