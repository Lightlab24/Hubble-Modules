import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import {
  moduleFieldDefault,
  type ModuleContext,
  type ModuleDocumentRequest,
  type ModuleExchange,
  type ModuleFeedback,
  type ModuleHostServices,
  type ModuleValues,
} from "@hubble/module-sdk";
import { actionSchemas as rossActions } from "../../../modules/ross-ultrix-ogp/src/actions.js";
import { ConnectionDefinitionSchema as rossConnection } from "../../../modules/ross-ultrix-ogp/src/config.js";
import { RossUltrixOgpConnectionManager } from "../../../modules/ross-ultrix-ogp/src/ross-ultrix-ogp-connection-manager.js";
import { routerSettings } from "../src/manifest.js";
import { routerModule } from "../src/module.js";
import { createRouterPageApi } from "../src/frontend/page-client.js";
import { SalvoModel } from "../src/frontend/salvo-client.js";
import type { SalvoDocument } from "../src/salvos.js";

/*
 * The Ross module with its Simulated router, as Hubble runs it: saved documents, the Router
 * page's commands, Button Matrix rows and key feedback. Nothing reaches a real router.
 */

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const blockUntilAborted = (signal?: AbortSignal) =>
  new Promise<never>((_resolve, reject) => {
    if (signal?.aborted) reject(new Error("Cancelled"));
    signal?.addEventListener("abort", () => reject(new Error("Cancelled")), {
      once: true,
    });
  });

function documentStore(initial: Record<string, unknown>) {
  const saved = new Map(
    Object.entries(initial).map(([id, value]) => [
      id,
      { revision: null as string | null, value },
    ]),
  );
  const moved = new Set<() => void>();
  const snapshot = (id: string) => ({
    workspaceId: randomUUID(),
    owner: { kind: "connection", connectionId: randomUUID(), moduleId: "hubble-ross-ultrix-ogp" },
    id,
    version: 1,
    revision: saved.get(id)!.revision,
    value: structuredClone(saved.get(id)!.value),
    canUndo: false,
    canRedo: false,
  });
  return {
    value: (id: string) => saved.get(id)!.value,
    /** Another window, an import or Undo changing a document behind the module's back. */
    replace(id: string, value: unknown) {
      const document = saved.get(id)!;
      document.value = structuredClone(value);
      document.revision = randomUUID();
      for (const wake of [...moved]) wake();
    },
    async request(input: ModuleDocumentRequest, signal?: AbortSignal) {
      if (input.method === "list") throw new Error("Not used by routers");
      const document = saved.get(input.id);
      if (!document) throw new Error(`Unknown document ${input.id}`);
      if (input.method === "watch") {
        while (document.revision === input.afterRevision)
          await new Promise<void>((resolve, reject) => {
            const wake = () => {
              moved.delete(wake);
              resolve();
            };
            moved.add(wake);
            blockUntilAborted(signal).catch((error: unknown) => {
              moved.delete(wake);
              reject(error as Error);
            });
          });
        return { status: "document", document: snapshot(input.id) };
      }
      if (input.method === "write") {
        if (input.expectedRevision !== document.revision)
          return { status: "conflict", document: snapshot(input.id) };
        document.value = structuredClone(input.value);
        document.revision = randomUUID();
        for (const wake of [...moved]) wake();
      }
      return { status: "document", document: snapshot(input.id) };
    },
  };
}

async function startRoss(options: { readonly automaticTake?: boolean } = {}) {
  const scope = {
    kind: "connection" as const,
    workspaceId: randomUUID(),
    connectionId: randomUUID(),
  };
  const reference = {
    kind: "hubble-context-reference",
    formatVersion: 1,
    workspaceId: scope.workspaceId,
    connectionId: scope.connectionId,
    contextId: randomUUID(),
    unresolved: false,
  };
  const groupId = randomUUID();
  const store = documentStore({
    "routing-groups": {
      contexts: [
        {
          reference,
          automaticTake: options.automaticTake ?? true,
          groups: [{ id: groupId, name: "Stage Left" }],
          groupAliases: {},
        },
      ],
    },
    "router-view": { zoom: 100 },
    "router-salvos": { salvos: [] },
  });
  const services = {
    request: async (
      service: string,
      _version: number,
      raw: unknown,
      signal?: AbortSignal,
    ) => {
      const input = raw as ModuleDocumentRequest;
      if (service === "contexts")
        return input.method === "watch"
          ? blockUntilAborted(signal)
          : {
              revision: "a".repeat(64),
              contexts: [{ name: "Ross", reference: structuredClone(reference) }],
            };
      if (service !== "documents")
        throw new Error(`Unexpected service ${service}`);
      return store.request(input, signal);
    },
  } as unknown as ModuleHostServices;
  const runtimeDirectory = await mkdtemp(path.join(tmpdir(), "ross-salvos-"));
  cleanups.push(() => rm(runtimeDirectory, { recursive: true, force: true }));
  let latest: unknown;
  const feedback: ModuleFeedback[] = [];
  const context: ModuleContext = {
    connectionEnabled: true,
    runtimeDirectory,
    scope,
    instanceId: randomUUID(),
    settings: {
      ...(Object.fromEntries(
        routerSettings("ross-ultrix-ogp").map((field) => [
          field.id,
          moduleFieldDefault(field),
        ]),
      ) as ModuleValues),
      simulated: true,
      sourceLimit: 40,
      destinationLimit: 40,
      levels: 4,
    },
    services,
    modules: {
      publish: vi.fn(async (_id: string, _version: number, value: unknown) => value),
    } as unknown as ModuleExchange,
    log: vi.fn(),
    publishFeedback: (item) => {
      feedback.push(item);
    },
    publishState: (state) => {
      latest = state;
    },
    publishEvent: vi.fn(),
  };
  const manager = new RossUltrixOgpConnectionManager();
  const instance = routerModule("ross-ultrix-ogp", () => manager, {
    connection: rossConnection,
    actions: rossActions,
  } as Parameters<typeof routerModule>[2]).createInstance(context);
  cleanups.push(() => instance.dispose());
  await instance.start();
  await vi.waitFor(() => expect(latest).toMatchObject({ phase: "ready" }), {
    timeout: 5000,
  });
  const call = (commandId: string, value: unknown = null) =>
    instance.call!(
      "page.routing",
      { sectionId: "router", commandId, value } as never,
      { signal: new AbortController().signal, log: vi.fn() },
    );
  const route = (destination: number, level: number) =>
    manager
      .queryRouteDestinations(scope.connectionId, {
        afterAddress: destination === 1 ? null : destination - 1,
        limit: 1,
        search: null,
        source: null,
        levels: [],
      })
      .entries[0]?.routes.find((item) => item.level === level)?.source ?? null;
  const matrixFields = (values: Record<string, unknown>) => ({
    contextId: reference.contextId,
    actionId: "row-1",
    actionColumnId: randomUUID(),
    values: { enabled: true, drivesTally: true, feedbackColor: "#37A65B", ...values },
  });
  const execute = (values: Record<string, unknown>) =>
    instance.execute(
      "matrix",
      matrixFields(values) as never,
      {
        signal: new AbortController().signal,
        log: vi.fn(),
        gesture: "press",
      } as never,
    );
  return {
    call,
    execute,
    feedback,
    groupId,
    instance,
    matrixFields,
    route,
    store,
  };
}

function lastFeedback(feedback: readonly ModuleFeedback[], key: string) {
  return [...feedback].reverse().find((item) => (item as { key?: string }).key === key);
}

async function saveOpening(ross: Awaited<ReturnType<typeof startRoss>>) {
  const salvoId = randomUUID();
  const state = (await ross.call("edit-salvos", [
    { type: "add-salvo", salvoId, name: "Opening" },
    {
      type: "set-sources",
      salvoId,
      changes: [
        { target: { destination: 3, newRowId: randomUUID() }, levels: [1, 2, 3, 4], source: 9 },
        { target: { destination: 4, newRowId: randomUUID() }, levels: [1], source: 10 },
        { target: { destination: 4, newRowId: randomUUID() }, levels: [2, 3, 4], source: 11 },
      ],
    },
  ])) as { revision: string; value: SalvoDocument };
  return { salvoId, state };
}

it("saves salvos in the workspace document and recalls one as a Take on the router", async () => {
  const ross = await startRoss();
  expect(await ross.call("settings")).toMatchObject({ salvos: true, tab: "routes" });
  const { salvoId, state } = await saveOpening(ross);
  expect(state.value.salvos.map((salvo) => salvo.name)).toEqual(["Opening"]);
  // Saved where workspace export and import carry module documents.
  expect(ross.store.value("router-salvos")).toEqual(state.value);
  // Nothing routed by saving it.
  expect(ross.route(3, 1)).toBe(3);

  await ross.call("recall-salvo", { salvoId });
  await vi.waitFor(() => {
    expect([1, 2, 3, 4].map((level) => ross.route(3, level))).toEqual([9, 9, 9, 9]);
    expect([1, 2, 3, 4].map((level) => ross.route(4, level))).toEqual([10, 11, 11, 11]);
  });
  // Routes the salvo doesn't name stay where they were.
  expect(ross.route(5, 1)).toBe(5);
});

it("refuses an edit that can't apply, with the reason, and saves nothing", async () => {
  const ross = await startRoss();
  const { salvoId, state } = await saveOpening(ross);
  const row = state.value.salvos[0]!.rows[0]!;
  await expect(
    ross.call("edit-salvos", [
      { type: "set-destination", salvoId, rowId: row.id, destination: 4 },
    ]),
  ).rejects.toThrow("Destination 4 is already in Opening");
  expect(ross.store.value("router-salvos")).toEqual(state.value);
});

it("every open page follows salvos changed elsewhere, and shows an edit before it saves", async () => {
  const ross = await startRoss();
  const bridge = {
    call: (commandId: string, value: unknown = null) => ross.call(commandId, value),
  };
  const failures: string[] = [];
  const page = new SalvoModel(bridge as never, (message) => failures.push(message));
  let revision: string | null | undefined;
  const api = createRouterPageApi(bridge as never, (_connection, _groups, salvos) => {
    revision = salvos;
    page.follow(salvos);
  });
  const opened = await api.connectRouterState(
    ((await ross.call("settings")) as { connection: { connectionId: string } }).connection
      .connectionId,
    () => {},
  );
  cleanups.push(() => api.disconnectRouterState());
  expect(opened).toBeDefined();
  await page.load();
  expect(page.view().document.salvos).toEqual([]);

  // Another window saves a salvo: this page reads it without being asked.
  await saveOpening(ross);
  await vi.waitFor(() => {
    expect(revision).toEqual(expect.any(String));
    expect(page.view().document.salvos.map((salvo) => salvo.name)).toEqual(["Opening"]);
  });

  // An edit shows at once, before its save answers.
  const salvoId = page.view().document.salvos[0]!.id;
  expect(page.edit([{ type: "rename-salvo", salvoId, name: "Walk-in" }])).toBe(true);
  expect(page.view().document.salvos[0]!.name).toBe("Walk-in");
  expect(page.view().saving).toBe(true);
  await vi.waitFor(() => expect(page.view().saving).toBe(false));
  expect(
    (ross.store.value("router-salvos") as SalvoDocument).salvos[0]!.name,
  ).toBe("Walk-in");
  expect(failures).toEqual([]);
});

it("a Button Matrix salvo key in a group recalls at once with Automatic Take on, and lights while the router has it", async () => {
  const ross = await startRoss({ automaticTake: true });
  const { salvoId } = await saveOpening(ross);
  const result = await ross.execute({
    actionType: "recall-salvo",
    actionGroup: ross.groupId,
    actionValue: salvoId,
  });
  expect(result).toMatchObject({ status: "success" });
  await vi.waitFor(() => expect(ross.route(4, 2)).toBe(11));

  await ross.instance.subscribeFeedback!([
    {
      id: "matrix",
      key: "salvo-key",
      fields: ross.matrixFields({
        actionType: "recall-salvo",
        actionGroup: ross.groupId,
        actionValue: salvoId,
      }),
    } as never,
  ], { signal: new AbortController().signal });
  await vi.waitFor(() => {
    const key = lastFeedback(ross.feedback, "salvo-key");
    expect(key).toMatchObject({
      state: "active",
      appearance: {
        backgroundColor: "#37A65B",
        cells: { actionValue: { label: "Opening" } },
      },
    });
  });
});

it("with Automatic Take off a salvo key holds the salvo for its group's Take, and a typed name works", async () => {
  const ross = await startRoss({ automaticTake: false });
  await saveOpening(ross);
  await ross.instance.subscribeFeedback!([
    {
      id: "matrix",
      key: "salvo-key",
      fields: ross.matrixFields({
        actionType: "recall-salvo",
        actionGroup: ross.groupId,
        actionValue: "opening",
      }),
    } as never,
  ], { signal: new AbortController().signal });
  expect(
    await ross.execute({
      actionType: "recall-salvo",
      actionGroup: ross.groupId,
      actionValue: "opening",
    }),
  ).toMatchObject({ status: "success" });
  // Held, not sent: the key shows the held amber.
  expect(ross.route(3, 1)).toBe(3);
  await vi.waitFor(() => {
    const key = lastFeedback(ross.feedback, "salvo-key");
    expect(key?.appearance?.backgroundColor).toBe("#FFC654");
  });

  expect(
    await ross.execute({ actionType: "take", actionGroup: ross.groupId }),
  ).toMatchObject({ status: "success" });
  await vi.waitFor(() => expect(ross.route(3, 1)).toBe(9));
  await vi.waitFor(() => {
    const key = lastFeedback(ross.feedback, "salvo-key");
    expect(key).toMatchObject({ state: "active" });
  });
});

it("a salvo key for a salvo that is gone fails with its name", async () => {
  const ross = await startRoss({ automaticTake: true });
  const result = await ross.execute({
    actionType: "recall-salvo",
    actionGroup: ross.groupId,
    actionValue: "Break",
  });
  expect(result).toMatchObject({ status: "failure" });
  expect(JSON.stringify(result)).toContain("No salvo called Break");
});

it("the Button Matrix lists the saved salvos by name for a salvo key", async () => {
  const ross = await startRoss();
  const { salvoId } = await saveOpening(ross);
  const page = await ross.instance.discoverChoices!({
    provider: "matrix-value",
    draft: { actionType: "recall-salvo", contextId: randomUUID() },
    search: "",
    cursor: null,
    limit: 50,
  } as never, { signal: new AbortController().signal } as never);
  expect(page.choices).toEqual([{ id: salvoId, label: "Opening" }]);
  const actions = await ross.instance.discoverChoices!({
    provider: "matrix-actions",
    draft: {
      contextId: (ross.matrixFields({}) as { contextId: string }).contextId,
    },
    search: "Recall",
    cursor: null,
    limit: 50,
  } as never, { signal: new AbortController().signal } as never);
  expect(actions.choices.map((choice) => choice.label)).toEqual([
    "Recall Salvo — Stage Left",
  ]);
});
