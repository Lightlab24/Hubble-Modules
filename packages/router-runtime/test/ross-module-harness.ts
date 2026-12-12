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
import { actionSchemas as kumoActions } from "../../../modules/aja-kumo/src/actions.js";
import { ConnectionDefinitionSchema as kumoConnection } from "../../../modules/aja-kumo/src/config.js";
import { AjaKumoConnectionManager } from "../../../modules/aja-kumo/src/aja-kumo-connection-manager.js";
import { actionSchemas as videohubActions } from "../../../modules/blackmagic-videohub/src/actions.js";
import { ConnectionDefinitionSchema as videohubConnection } from "../../../modules/blackmagic-videohub/src/config.js";
import { BlackmagicVideohubConnectionManager } from "../../../modules/blackmagic-videohub/src/blackmagic-videohub-connection-manager.js";
import { actionSchemas as quartzActions } from "../../../modules/evertz-quartz/src/actions.js";
import { ConnectionDefinitionSchema as quartzConnection } from "../../../modules/evertz-quartz/src/config.js";
import { EvertzQuartzConnectionManager } from "../../../modules/evertz-quartz/src/evertz-quartz-connection-manager.js";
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

/** Each router's module parts, run as Hubble runs them on its Simulated router. */
const ROUTER_PARTS = {
  "ross-ultrix-ogp": {
    manager: () => new RossUltrixOgpConnectionManager(),
    connection: rossConnection,
    actions: rossActions,
  },
  "aja-kumo": {
    manager: () => new AjaKumoConnectionManager(),
    connection: kumoConnection,
    actions: kumoActions,
  },
  "blackmagic-videohub": {
    manager: () => new BlackmagicVideohubConnectionManager(),
    connection: videohubConnection,
    actions: videohubActions,
  },
  "evertz-quartz": {
    manager: () => new EvertzQuartzConnectionManager(),
    connection: quartzConnection,
    actions: quartzActions,
  },
} as const;
export type HarnessRouterType = keyof typeof ROUTER_PARTS;

export function startRoss(options: { readonly automaticTake?: boolean } = {}) {
  return startRouter("ross-ultrix-ogp", options);
}

/** A router module with its Simulated router, one routing group and empty salvos. */
export async function startRouter(
  type: HarnessRouterType,
  options: { readonly automaticTake?: boolean } = {},
) {
  const parts = ROUTER_PARTS[type];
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
        routerSettings(type).map((field) => [
          field.id,
          moduleFieldDefault(field),
        ]),
      ) as ModuleValues),
      simulated: true,
      sourceLimit: 40,
      destinationLimit: 40,
      ...(type === "ross-ultrix-ogp" || type === "evertz-quartz" ? { levels: 4 } : {}),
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
  const manager = parts.manager();
  const instance = routerModule(type, () => manager, {
    connection: parts.connection,
    actions: parts.actions,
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

