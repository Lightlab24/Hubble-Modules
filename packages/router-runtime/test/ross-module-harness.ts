import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, vi } from "vitest";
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

/*
 * The Ross module with its Simulated router, as Hubble runs it: saved documents, the Router
 * page's commands, Button Matrix rows and key feedback. Nothing reaches a real router.
 */

export const cleanups: (() => unknown)[] = [];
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

export function documentStore(initial: Record<string, unknown>) {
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

export async function startRoss(options: { readonly automaticTake?: boolean } = {}) {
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
    connectionId: scope.connectionId,
    execute,
    feedback,
    groupId,
    instance,
    manager,
    matrixFields,
    route,
    store,
  };
}

