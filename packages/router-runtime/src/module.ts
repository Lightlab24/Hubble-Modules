import {
  createModuleDataPublisher,
  publishModuleData,
  type ModuleDataSettle,
} from "@hubble/module-contracts/observations";
import type { ModuleSchemas } from "@hubble/module-runtime-helpers/managed";
import {
  legacyExecution,
  managedModule,
} from "@hubble/module-runtime-helpers/managed";
import { randomUUID } from "node:crypto";
import type {
  HubbleModule,
  ModuleJsonValue,
  ModuleValues,
  ModuleFeedback,
  ModuleFeedbackSubscription,
} from "@hubble/module-sdk";
import { createRouterFeedbackPublisher } from "./feedback-publisher.js";
import { RouterPageRuntime } from "./page-runtime.js";
import { localRouterManager } from "./local-connection-manager.js";
import { connectionView } from "./frontend/connection-view.js";
import { groupPage, editRouterGroups } from "./group-page.js";
import { createRoutingStatePublisher } from "./routing-state-publisher.js";
import {
  createModuleDocumentClient,
  ModuleDocumentConflictError,
} from "@hubble/module-sdk";
import { RouterGroupController } from "./group-controller.js";
import { migrateRouterGroups, prepareRouterGroups } from "./group-document.js";
import {
  routerMatrixAction,
  routerMatrixChoices,
  routerMatrixDestination,
  createRouterMatrixFeedback,
} from "./matrix.js";
import { z } from "zod";
import { routePublic, routerReadiness } from "./public-api.js";
import {
  createRoutesPublisher,
  ROUTES_DATA_ID,
  ROUTES_DATA_VERSION,
  routesReport,
} from "./route-report.js";
import {
  RouterActionExecutor,
  type RossRouteGroupActionRuntimeContract,
  type RouterActionDefinition,
} from "./actions.js";
import type { RouterConnectionManagerContract } from "./connection-contract.js";
import {
  InterrogateRouterTargetsRequestSchema,
  RouteCrosspointsRequestSchema,
} from "./requests.js";
import type { RouterConnectionDefinition } from "./types.js";
import { SalvoStore } from "./salvo-store.js";
import {
  DestinationsLayoutInputSchema,
  readDestinationsLayout,
  type DestinationsLayout,
} from "./destinations-layout.js";
import {
  MatrixLayoutInputSchema,
  matrixLayoutJson,
  readMatrixLayout,
  type MatrixLayout,
} from "./matrix-layout.js";
import { recallSalvo } from "./salvo-recall.js";
import { recallFromPage, routerOwnSalvos, storeOnRouter } from "./salvo-page.js";
import { findSalvo, PageSalvoEditsSchema, SalvoEditError } from "./salvos.js";
import {
  RouterNameChangesSchema,
  type RouterNamesService,
} from "./router-names.js";
import { LevelNameStore } from "./level-name-store.js";
import { routerZoomSeed, withoutRouterZoom } from "./router-zoom-seed.js";
import { LevelNameEditError, LevelNameEditsSchema } from "./level-names.js";

const address = z.int().positive().max(65536);
const levels = z.array(z.int().positive().max(256)).max(256);
const direct = z.object({
  source: address,
  destination: address,
  levels: levels.optional(),
});
const json = (value: unknown): ModuleJsonValue =>
  JSON.parse(JSON.stringify(value)) as ModuleJsonValue;

export function routerModule(
  type: RouterConnectionDefinition["type"],
  createManager: () => RouterConnectionManagerContract,
  schemas: ModuleSchemas<RouterConnectionDefinition, RouterActionDefinition>,
): HubbleModule {
  return {
    migrateDocument: migrateRouterGroups,
    createInstance(context) {
      const connectionEnabled = context.connectionEnabled !== false;
      const manager = connectionEnabled
        ? createManager()
        : localRouterManager();
      const feedbackColumn = randomUUID();
      const feedbackActions = new WeakMap<
        ModuleFeedbackSubscription,
        RouterActionDefinition | null
      >();
      const feedbackPublisher = createRouterFeedbackPublisher(
        (subscriptions) => {
          if (!subscriptions.length || context.scope.kind !== "connection")
            return [];
          const { workspaceId, connectionId } = context.scope;
          const render = createRouterMatrixFeedback(
            workspaceId,
            groupController,
            manager.snapshots(),
            salvoStore?.state().value.salvos ?? [],
            keyTextNumbers,
          );
          return subscriptions.map((subscription): ModuleFeedback => {
            let action = feedbackActions.get(subscription);
            try {
              if (action === undefined) {
                const fields = subscription.fields;
                const mapped = routerMatrixAction(
                  type,
                  fields,
                  context.settings,
                );
                const schema = schemas.actions[mapped.id];
                if (!schema) throw new Error("Unknown routing feedback");
                action = schema.parse({
                  ...mapped.fields,
                  type: mapped.id,
                  actionId: fields.actionId ?? "matrix-feedback",
                  actionColumnId: fields.actionColumnId ?? feedbackColumn,
                  connectionId,
                  enabled: (fields.values as ModuleValues)?.enabled !== false,
                  interaction: "press",
                });
                feedbackActions.set(subscription, action);
              }
              if (action) return { ...subscription, ...render(action) };
            } catch {
              if (action === undefined) feedbackActions.set(subscription, null);
            }
            return {
              ...subscription,
              state: "unavailable",
              observedAt: null,
              appearance: { backgroundColor: null, glow: null },
            };
          });
        },
        (feedback) => context.publishFeedback(feedback),
      );
      const emitFeedback = feedbackPublisher.invalidate;
      // Key text from a SRC / DST cell: the router's name, or the number with it. Saved with
      // the page's other preferences, so it travels with the workspace.
      let keyTextNumbers = false;
      const readKeyText = async (signal?: AbortSignal) => {
        const saved = await documents.read("router-view", signal);
        const next = routerViewPreferences(saved.value).keyTextNumbers;
        if (next === keyTextNumbers) return;
        keyTextNumbers = next;
        emitFeedback();
      };
      const pageRuntime =
        context.scope.kind === "connection"
          ? new RouterPageRuntime(manager, context.scope.connectionId)
          : null;
      const documents = createModuleDocumentClient(context.services!);
      // Every router keeps Hubble salvos; every open page and salvo key follows the saved copy.
      const salvoStore =
        context.scope.kind === "connection"
          ? new SalvoStore(documents, (state) => {
              pageRuntime?.notifySalvos(state.revision);
              emitFeedback();
            })
          : null;
      const recallSavedSalvo = async (
        reference: string,
        signal?: AbortSignal,
      ): Promise<void> => {
        if (salvoStore === null || context.scope.kind !== "connection")
          throw new Error("This router has no salvos");
        const salvo = findSalvo(salvoStore.state().value.salvos, reference);
        if (salvo === undefined)
          throw new Error(`No salvo called ${reference.trim()}`);
        await recallSalvo(manager, context.scope.connectionId, salvo, signal);
      };
      // Hubble's own level names for a router with levels, saved in the workspace. Every open
      // page reads them again when they change, as it does the router's names.
      const levelNameStore =
        (type === "ross-ultrix-ogp" || type === "evertz-quartz") &&
        context.scope.kind === "connection"
          ? new LevelNameStore(documents, () => pageRuntime?.notifyNames())
          : null;
      const levelCount = (): number => {
        const definition = manager.snapshots()[0]?.definition;
        return definition !== undefined && "levels" in definition
          ? definition.levels
          : 1;
      };
      // Names kept on the router itself. The manager makes the service with its client.
      const routerNames = (): RouterNamesService | null =>
        connectionEnabled && context.scope.kind === "connection"
          ? (manager.names?.(context.scope.connectionId) ?? null)
          : null;
      /**
       * After a rename, the names Routes, the Matrix and keys show are read again over OGP. The
       * router answers the rename before its OGP lists have the new names: about 10 seconds
       * before, measured on an Ultrix (December 14, 2026), longer than these reads go on. A
       * manager with `expectNames` shows the new names at once and keeps them until the router's
       * list has them; these reads then find them shown and stop after the first.
       */
      let nameFollow: ReturnType<typeof setTimeout> | null = null;
      const followRename = (
        renamed: readonly {
          readonly kind: "source" | "destination";
          readonly address: number;
          readonly name: string;
        }[],
      ) => {
        if (context.scope.kind !== "connection") return;
        const connectionId = context.scope.connectionId;
        const shown = ({ kind, address, name }: (typeof renamed)[number]) => {
          const query = {
            afterAddress: address === 1 ? null : address - 1,
            limit: 1,
            search: null,
          };
          try {
            const entry =
              kind === "source"
                ? manager.queryRouteSources(connectionId, query).entries[0]
                : manager.queryRouteDestinations(connectionId, {
                    ...query,
                    source: null,
                    levels: [],
                  }).entries[0];
            // A row outside the loaded range can't be checked; don't wait for it.
            return entry?.address !== address || entry.label === name;
          } catch {
            return true;
          }
        };
        const waits = [400, 600, 1000, 2000, 4000];
        // A description alone shows nowhere that can be checked: two reads cover the lag.
        const attempts = renamed.length === 0 ? 2 : waits.length;
        let attempt = 0;
        const next = () => {
          nameFollow = setTimeout(() => {
            nameFollow = null;
            if (!started) return;
            void manager
              .refreshNames(connectionId)
              .catch(() => {
                // A router that is away refreshes its names when it is back.
              })
              .then(() => {
                attempt += 1;
                if (!started || nameFollow !== null) return;
                if (attempt < attempts && (renamed.length === 0 || !renamed.every(shown)))
                  next();
              });
          }, waits[attempt]);
        };
        if (nameFollow !== null) clearTimeout(nameFollow);
        next();
      };
      // Frontends follow this revision, so every open view shows saved routing settings.
      const statePublisher = createRoutingStatePublisher(context.publishState, {
        simulated: context.settings.simulated === true,
      });
      const groupController = new RouterGroupController(
        context,
        manager,
        () => {
          emitFeedback();
          const state = groupController.snapshot();
          statePublisher.setRevision(state.document?.revision ?? null);
          pageRuntime?.notifyGroups([
            state.document?.revision,
            state.contexts.map((item) => [item.reference.contextId, item.name]),
          ]);
        },
        salvoStore ? { recallSalvo: recallSavedSalvo } : {},
      );
      let unsubscribeGroups = () => {};
      let unsubscribeFeedback = () => {};
      const driverSettings = { ...context.settings };
      // A blank size arrives as null; the driver reads a missing one as every address detected.
      if (type !== "evertz-quartz")
        for (const field of ["sourceLimit", "destinationLimit"])
          if (driverSettings[field] === null) delete driverSettings[field];
      let started = false;
      let unsubscribePublic = () => {};
      let lastPublic = "";
      const publish = () => {
        if (!connectionEnabled) return;
        const value = routerReadiness(
          manager,
          context.scope.kind === "connection" ? context.scope.connectionId : "",
        );
        const key = JSON.stringify(value);
        if (key === lastPublic) return;
        lastPublic = key;
        void context.modules?.publish("router", 1, value).catch((error) =>
          context.log({
            level: "error",
            stage: "publish-router",
            message: String(error).slice(0, 500),
          }),
        );
      };
      const ready = () => {
        if (!connectionEnabled || context.scope.kind !== "connection")
          return false;
        const value = routerReadiness(manager, context.scope.connectionId) as {
          ready?: unknown;
        };
        return value.ready === true;
      };
      // What is on this router's outputs, for a module that routes and checks (route-report.ts).
      const routesPublisher = createRoutesPublisher((value) => {
        if (!connectionEnabled) return;
        void context.modules
          ?.publish(ROUTES_DATA_ID, ROUTES_DATA_VERSION, value)
          .catch((error) =>
            context.log({
              level: "error",
              stage: "publish-routes",
              message: String(error).slice(0, 500),
            }),
          );
      }, ready);
      let unsubscribeRoutes = () => {};
      const legacy = managedModule(
        type,
        (definition, context) => {
          const connectionId = definition.connectionId;
          const groups = Object.fromEntries(
            [
              "selectSource",
              "selectDestination",
              "cycleDestination",
              "take",
              "selectSalvo",
              "toggleGroupEnabled",
            ].map((method) => [
              method,
              async (input: unknown) => {
                await groupController.dispatch(
                  method as
                    | "selectSource"
                    | "selectDestination"
                    | "cycleDestination"
                    | "take"
                    | "selectSalvo"
                    | "toggleGroupEnabled",
                  input,
                );
              },
            ]),
          ) as unknown as RossRouteGroupActionRuntimeContract;
          const executor = new RouterActionExecutor(
            manager,
            groups,
            context.scope.workspaceId,
          );
          const watches = new Map<string, () => void>();
          let unsubscribeState = () => {};
          let unsubscribePrimary = () => {};
          const emit = (channel: string, value: unknown) => {
            if (!context.publishEvent)
              throw new Error("Host lacks router observation support");
            publishModuleData(
              context.publishEvent.bind(context),
              channel,
              value,
            );
          };
          const publisher = createModuleDataPublisher((channel, value) => {
            if (!context.publishEvent)
              throw new Error("Host lacks router observations");
            context.publishEvent(channel, value);
          }, routerSnapshotSettle(definition));
          return {
            start() {
              manager.reconcile([definition]);
              unsubscribeState = manager.subscribeRouteState(
                connectionId,
                (event) => {
                  emit("router.state", {
                    event,
                    state: manager.routeState(connectionId),
                  });
                  publish();
                  emitFeedback();
                },
              );
              unsubscribePrimary = manager.subscribePrimaryRouteFeedback(
                (snapshots) => {
                  publisher.publish("router.primary", snapshots);
                },
              );
            },
            stop() {
              publisher.close();
              unsubscribeState();
              unsubscribePrimary();
              for (const unsubscribe of watches.values()) unsubscribe();
              watches.clear();
              manager.stop();
            },
            subscribe: (listener) =>
              manager.subscribe((snapshots) => {
                listener(
                  snapshots.map((snapshot) => ({
                    ...snapshot,
                    routingState: manager.routeState(
                      snapshot.definition.connectionId,
                    ),
                  })),
                );
              }),
            execute: (action, execution) =>
              executor.execute(
                action as RouterActionDefinition,
                legacyExecution(execution),
              ),
            async call(method, value, signal) {
              if (signal.aborted)
                throw new Error("Cancelled before router dispatch");
              switch (method) {
                case "refreshNames":
                  return manager.refreshNames(connectionId);
                case "setDestinationLock": {
                  const input = z
                    .strictObject({ destination: address, locked: z.boolean() })
                    .parse(value);
                  if (!manager.setDestinationLock)
                    throw new Error("Destination locking is unavailable");
                  return manager.setDestinationLock(
                    connectionId,
                    input.destination,
                    input.locked,
                    signal,
                  );
                }
                case "recallSalvo": {
                  if (!manager.recallSalvo)
                    throw new Error("Salvos are unavailable");
                  return manager.recallSalvo(
                    connectionId,
                    address.parse(value),
                    signal,
                  );
                }
                case "routeCrosspoints":
                  // Hubble's own router view checks for a result that stops at the first
                  // failure, so its command goes one crosspoint at a time, as before.
                  return manager.routeCrosspoints(
                    {
                      ...RouteCrosspointsRequestSchema.parse(value),
                      connectionId,
                    },
                    { inOrder: true },
                  );
                case "interrogateRouteTargets":
                  return manager.interrogateRouteTargets({
                    ...InterrogateRouterTargetsRequestSchema.parse(value),
                    connectionId,
                  });
                case "selectDestination": {
                  manager.selectDestination(connectionId, address.parse(value));
                  return;
                }
                case "selectSource":
                case "submitSelectSource": {
                  const input = z
                    .strictObject({
                      source: address,
                      levels: levels.optional(),
                    })
                    .parse(value);
                  return method === "submitSelectSource" &&
                    manager.submitSelectSource
                    ? manager.submitSelectSource(
                        connectionId,
                        input.source,
                        input.levels,
                      )
                    : manager.selectSource(
                        connectionId,
                        input.source,
                        input.levels,
                      );
                }
                case "take":
                case "submitTake": {
                  const selected =
                    value === null ? undefined : levels.parse(value);
                  return method === "submitTake" && manager.submitTake
                    ? manager.submitTake(connectionId, selected)
                    : manager.take(connectionId, selected);
                }
                case "directRoute":
                case "submitDirectRoute":
                case "submitDirectRouteTracked": {
                  const parsed = direct.parse(value);
                  const input = {
                    connectionId,
                    source: parsed.source,
                    destination: parsed.destination,
                    signal,
                    ...(parsed.levels ? { levels: parsed.levels } : {}),
                  };
                  if (method === "directRoute")
                    return manager.directRoute(input);
                  if (method === "submitDirectRoute")
                    return (
                      manager.submitDirectRoute?.(input) ??
                      manager.directRoute(input)
                    );
                  const id = z.object({ id: z.uuid() }).parse(value).id;
                  const submission = manager.submitDirectRouteTracked(input);
                  const report = (
                    stage: "accepted" | "settled",
                    error?: unknown,
                  ) => {
                    emit("router.submission", {
                      id,
                      stage,
                      ok: error === undefined,
                      message:
                        error instanceof Error
                          ? error.message.slice(0, 1000)
                          : null,
                    });
                  };
                  void submission.accepted.then(
                    () => {
                      report("accepted");
                    },
                    (error: unknown) => {
                      report("accepted", error);
                    },
                  );
                  await submission.settled.then(
                    () => {
                      report("settled");
                    },
                    (error: unknown) => {
                      report("settled", error);
                      throw error;
                    },
                  );
                  return null;
                }
                case "watch": {
                  const input = z
                    .strictObject({
                      id: z.uuid(),
                      destination: address,
                      levels: levels.min(1),
                    })
                    .parse(value);
                  watches.get(input.id)?.();
                  if (!watches.has(input.id) && watches.size >= 1024)
                    throw new Error("Confirmed-route watch capacity reached");
                  watches.set(
                    input.id,
                    manager.watchConfirmedRouteTarget(
                      {
                        connectionId,
                        destination: input.destination,
                        levels: input.levels,
                      },
                      (snapshot) => {
                        emit("router.watch", { id: input.id, snapshot });
                      },
                    ),
                  );
                  return null;
                }
                case "unwatch": {
                  const id = z.uuid().parse(value);
                  watches.get(id)?.();
                  watches.delete(id);
                  return null;
                }
                default:
                  throw new Error("Unsupported router service");
              }
            },
          };
        },
        {
          kind: "submitted",
          summary:
            "Router adapter completed at its existing command submission boundary",
        },
        schemas,
        { snapshotSettle: routerSnapshotSettle },
      ).createInstance({
        ...context,
        settings: driverSettings,
        publishState: statePublisher.publish,
      });
      return {
        ...legacy,
        async start() {
          started = true;
          await legacy.start();
          await groupController.start();
          await salvoStore?.start();
          await levelNameStore?.start();
          await readKeyText().catch(() => {
            // Unreadable preferences leave the name alone on keys.
          });
          pageRuntime?.start();
          routerNames()?.prepare?.();
          unsubscribeGroups = groupController.runtime.subscribe(emitFeedback);
          unsubscribePublic = manager.subscribe(() => {
            publish();
            routesPublisher.checkReady();
            emitFeedback();
          });
          if (context.scope.kind === "connection" && manager.routeSource) {
            try {
              unsubscribeRoutes = manager.subscribeRouteState(
                context.scope.connectionId,
                (event) => {
                  if (event.type === "reset" || event.type === "delta")
                    routesPublisher.changed();
                },
              );
            } catch {
              // A connection the manager doesn't hold reports no routes.
            }
          }
          routesPublisher.checkReady();
          unsubscribeFeedback =
            manager.subscribePrimaryRouteFeedback(emitFeedback);
          publish();
        },
        async execute(id, fields, execution) {
          if (id === "matrix") {
            try {
              const mapped = routerMatrixAction(type, fields, context.settings);
              if (
                !connectionEnabled &&
                !mapped.id.endsWith(".toggle-group-enabled")
              )
                return {
                  status: "failure",
                  category: "unavailable",
                  message: "Router connection is disabled",
                };
              const result = await legacy.execute(
                mapped.id,
                {
                  actionId: fields.actionId ?? randomUUID(),
                  actionColumnId: fields.actionColumnId ?? randomUUID(),
                  ...mapped.fields,
                },
                execution,
              );
              if (result.status === "success") statePublisher.noteKeyPressed();
              return result;
            } catch (error) {
              return {
                status: "failure",
                category: "invalid-config",
                message:
                  error instanceof Error
                    ? error.message
                    : "Invalid routing action",
              };
            }
          }
          if (!connectionEnabled && !id.endsWith(".toggle-group-enabled"))
            return {
              status: "failure",
              category: "unavailable",
              message: "Router connection is disabled",
            };
          if (id !== "route") {
            const result = await legacy.execute(id, fields, execution);
            if (result.status === "success") statePublisher.noteKeyPressed();
            return result;
          }
          if (!started || context.scope.kind !== "connection")
            return {
              status: "failure",
              category: "unavailable",
              message: "Router module is stopped",
            };
          return routePublic(
            manager,
            context.scope.connectionId,
            fields,
            execution,
          );
        },
        queryData(query) {
          if (query.version === 1 && query.id === "prepare-routing-groups")
            return prepareRouterGroups(query.input);
          if (query.version === 1 && query.id === "routing-groups")
            return json(
              groupPage(
                groupController,
                z
                  .uuid()
                  .nullable()
                  .parse(query.input ?? null),
              ),
            );
          if (
            query.id === ROUTES_DATA_ID &&
            query.version === ROUTES_DATA_VERSION &&
            context.scope.kind === "connection"
          )
            return routesReport(
              manager,
              context.scope.connectionId,
              ready(),
              routesPublisher.revision(),
              query.input,
            );
          if (
            query.id !== "router" ||
            query.version !== 1 ||
            context.scope.kind !== "connection"
          )
            throw new Error("Unsupported router query");
          return routerReadiness(manager, context.scope.connectionId);
        },
        async discoverChoices(query) {
          if (context.scope.kind !== "connection")
            throw new Error("Router scope unavailable");
          await groupController.refresh();
          return routerMatrixChoices(
            type,
            manager,
            groupController,
            context.scope.connectionId,
            query,
            salvoStore === null
              ? []
              : (await salvoStore.read()).value.salvos,
          );
        },
        async subscribeFeedback(subscriptions) {
          const matrix = subscriptions.filter((item) => item.id === "matrix");
          statePublisher.setMatrixKeys(matrix.length);
          if (connectionEnabled)
            await groupController.observeMatrixDestinations(
              matrix.flatMap(({ fields }) => {
                const row = routerMatrixDestination(type, fields);
                return row ? [row] : [];
              }),
            );
          feedbackPublisher.subscribe(matrix);
        },
        async call(method, value, execution) {
          /** Saves "router-view" as `next` makes it from what is saved; null saves nothing. */
          const updateView = async (
            next: (
              saved: ModuleJsonValue,
            ) => Record<string, ModuleJsonValue> | null,
          ) => {
            for (let attempt = 0; attempt < 3; attempt++) {
              const current = await documents.read(
                "router-view",
                execution.signal,
              );
              const value = next(current.value);
              if (value === null) return;
              try {
                await documents.write(current, value, execution.signal);
                return;
              } catch (error) {
                if (
                  !(error instanceof ModuleDocumentConflictError) ||
                  attempt === 2
                )
                  throw error;
              }
            }
          };
          const saveViewPreference = (
            change: Record<string, ModuleJsonValue>,
          ) =>
            updateView((saved) => ({
              // Keep the other preferences; they all share this document.
              ...(typeof saved === "object" &&
              saved !== null &&
              !Array.isArray(saved)
                ? (saved as Record<string, ModuleJsonValue>)
                : {}),
              ...change,
            }));
          const routingSettingsCall = async (
            commandId: string,
            input: ModuleJsonValue,
          ) => {
            if (commandId === "groups") {
              await groupController.refresh();
              return json(
                groupPage(groupController, z.uuid().nullable().parse(input)),
              );
            }
            if (commandId === "edit-group")
              return json(
                await editRouterGroups(
                  groupController,
                  input,
                  execution.signal,
                ),
              );
            if (commandId === "key-text") {
              // Another window, an import or Undo may have changed it.
              await readKeyText(execution.signal);
              return json({ numbers: keyTextNumbers });
            }
            if (commandId === "set-key-text") {
              const { numbers } = z
                .strictObject({ numbers: z.boolean() })
                .parse(input);
              await saveViewPreference({ keyTextNumbers: numbers });
              keyTextNumbers = numbers;
              // Keys redraw with the new text, and other open pages read the switch again.
              emitFeedback();
              pageRuntime?.notifyGroups(["key-text", numbers, Date.now()]);
              return json({ numbers });
            }
            throw new Error("Unknown routing settings command");
          };
          if (method === "page.routing-settings") {
            const input = z
              .strictObject({
                sectionId: z.literal("routing-settings"),
                commandId: z.string(),
                value: z.json(),
              })
              .parse(value);
            return routingSettingsCall(
              input.commandId,
              input.value as ModuleJsonValue,
            );
          }
          if (method === "page.routing") {
            const input = z
              .strictObject({
                sectionId: z.literal("router"),
                commandId: z.string(),
                value: z.json(),
              })
              .parse(value);
            if (!pageRuntime) throw new Error("Router page unavailable");
            switch (input.commandId) {
              case "settings": {
                const snapshot = manager.snapshots()[0];
                if (!snapshot) throw new Error("Router connection unavailable");
                const saved = await documents.read(
                  "router-view",
                  execution.signal,
                );
                const view = routerViewPreferences(saved.value);
                return json({
                  connection: connectionView(snapshot),
                  automaticTake: view.automaticTake,
                  view: view.view,
                  tab:
                    (view.tab === "salvos" && salvoStore === null) ||
                    (view.tab === "names" && routerNames() === null)
                      ? "routes"
                      : view.tab,
                  salvos: salvoStore !== null,
                  names: routerNames() !== null,
                  destinations: view.destinations,
                  matrix: matrixLayoutJson(view.matrix),
                  // The Router zoom an earlier version saved, as each sheet's first zoom on this
                  // Mac, until the page says it has taken it (router-zoom-seed.ts).
                  zoomSeed: routerZoomSeed(saved.value),
                });
              }
              case "zoom-seeded":
                // The page has taken the old Router zoom: it leaves the document, once.
                await updateView((saved) =>
                  withoutRouterZoom(saved) as Record<string, ModuleJsonValue> | null,
                );
                return null;
              case "names":
              case "rename-names": {
                const names = routerNames();
                if (names === null)
                  throw new Error("This router's names can't be changed from Hubble");
                if (input.commandId === "names")
                  return pageRuntime.commandResult(async () => ({
                    ...(await names.read(execution.signal)),
                    // The last line names the router before Rename on router.
                    router: manager.snapshots()[0]?.definition.name ?? "",
                  }));
                const changes = RouterNameChangesSchema.parse(input.value);
                await names.rename(changes, execution.signal);
                pageRuntime.notifyNames();
                // A KUMO or Videohub publishes each confirmed name to keys and lists itself.
                if ("publishesRenames" in names && names.publishesRenames === true)
                  return null;
                // Patch, the Spreadsheet and keys read their names over OGP: refresh those
                // too, so a rename shows everywhere without Refresh router names.
                const renamed = changes.flatMap(({ kind, address, name }) =>
                  name === undefined ? [] : [{ kind, address, name }],
                );
                // The router's OGP lists show a rename about 10 seconds late: Routes, the
                // Matrix and keys show it now, and the reads after it bring the rest.
                if (context.scope.kind === "connection" && renamed.length > 0)
                  manager.expectNames?.(context.scope.connectionId, renamed);
                followRename(renamed);
                return null;
              }
              case "level-names":
              case "edit-level-names": {
                // A router of one level has nothing to name: its page shows no Levels sheet.
                if (input.commandId === "level-names")
                  return json({
                    count: levelCount(),
                    levels:
                      levelNameStore === null
                        ? []
                        : (await levelNameStore.read(execution.signal)).value.levels,
                  });
                if (levelNameStore === null)
                  throw new Error("This router has one level");
                try {
                  const saved = await levelNameStore.edit(
                    LevelNameEditsSchema.parse(input.value),
                    execution.signal,
                  );
                  return json({ count: levelCount(), levels: saved.value.levels });
                } catch (error) {
                  if (error instanceof LevelNameEditError) throw new Error(error.message);
                  throw error;
                }
              }
              case "refresh": {
                // Refresh router names. The route lists refresh at once; the Names lists
                // are read again behind it, and every open page takes them when they arrive.
                const names = routerNames();
                if (names !== null)
                  void names.read(undefined, { refresh: true }).then(
                    () => pageRuntime.notifyNames(),
                    () => pageRuntime.notifyNames(),
                  );
                return pageRuntime.call(
                  input.commandId,
                  input.value,
                  execution.signal,
                );
              }
              case "salvos":
              case "edit-salvos":
              case "store-salvo":
              case "recall-salvo": {
                if (salvoStore === null)
                  throw new Error("This router has no salvos");
                if (input.commandId === "salvos")
                  return json({
                    ...(await salvoStore.read(execution.signal)),
                    router: routerOwnSalvos(type, manager.snapshots()[0]),
                  });
                if (input.commandId === "recall-salvo")
                  return json(
                    await recallFromPage({
                      manager,
                      connectionId: context.scope.kind === "connection" ? context.scope.connectionId : "",
                      type,
                      store: salvoStore,
                      value: input.value,
                      signal: execution.signal,
                    }),
                  );
                if (input.commandId === "store-salvo")
                  return json(
                    await storeOnRouter({
                      manager,
                      connectionId: context.scope.kind === "connection" ? context.scope.connectionId : "",
                      type,
                      store: salvoStore,
                      value: input.value,
                      signal: execution.signal,
                    }),
                  );
                try {
                  return json(
                    await salvoStore.edit(
                      PageSalvoEditsSchema.parse(input.value),
                      execution.signal,
                    ),
                  );
                } catch (error) {
                  // The page shows this in its fading message and puts the edit back.
                  if (error instanceof SalvoEditError) throw new Error(error.message);
                  throw error;
                }
              }
              case "set-view":
              case "set-tab":
              case "set-automatic-take":
              case "set-destinations-layout":
              case "set-matrix-layout": {
                const change: Record<string, ModuleJsonValue> =
                  input.commandId === "set-view"
                    ? { view: RouterPageViewSchema.parse(input.value) }
                    : input.commandId === "set-tab"
                      ? { tab: RouterPageTabSchema.parse(input.value) }
                      : input.commandId === "set-destinations-layout"
                        ? {
                            destinations: json(
                              DestinationsLayoutInputSchema.parse(input.value),
                            ),
                          }
                        : input.commandId === "set-matrix-layout"
                          ? {
                              matrix: json(
                                matrixLayoutJson(
                                  MatrixLayoutInputSchema.parse(input.value),
                                ),
                              ),
                            }
                          : { automaticTake: z.boolean().parse(input.value) };
                await saveViewPreference(change);
                return null;
              }
              case "groups":
              case "edit-group":
              case "key-text":
              case "set-key-text":
                return routingSettingsCall(
                  input.commandId,
                  input.value as ModuleJsonValue,
                );
              default:
                return pageRuntime.call(
                  input.commandId,
                  input.value,
                  execution.signal,
                );
            }
          }
          if (method === "editRoutingGroups")
            return json(
              await editRouterGroups(groupController, value, execution.signal),
            );
          return legacy.call!(method, value, execution);
        },
        async dispose() {
          started = false;
          feedbackPublisher.close();
          routesPublisher.close();
          unsubscribeRoutes();
          unsubscribeGroups();
          unsubscribePublic();
          unsubscribeFeedback();
          pageRuntime?.stop();
          if (nameFollow !== null) clearTimeout(nameFollow);
          await salvoStore?.stop();
          await levelNameStore?.stop();
          await groupController.stop();
          await legacy.dispose();
        },
      };
    },
  };
}

/**
 * How Routes and Salvos show. Saved data keeps the older names: "routes" (once the Spreadsheet)
 * is Destinations and "patch" is Matrix.
 */
const RouterPageViewSchema = z.enum(["patch", "routes"]);
/** What the page shows: live routes, saved salvos (Ross), the router's names, or its settings. */
const RouterPageTabSchema = z.enum(["routes", "salvos", "names", "settings"]);

/**
 * Router page preferences; Automatic Take here is the page's own, not the Button Matrix's.
 *
 * The Router zoom an earlier version saved here (`zoom`, in percent) is not one of them: each
 * sheet's zoom is Hubble's now, kept on this Mac (owner decision 17). The page reads it once more
 * through `routerZoomSeed`, as each sheet's first zoom, and `zoom-seeded` then takes it out of the
 * document (owner decision 35, router-zoom-seed.ts). Until then every save keeps it as it was.
 */
export function routerViewPreferences(value: unknown): {
  readonly automaticTake: boolean;
  readonly view: "patch" | "routes";
  readonly tab: "routes" | "salvos" | "names" | "settings";
  /** Key text from a SRC / DST cell shows the number with the name. */
  readonly keyTextNumbers: boolean;
  /** The Destinations view's Sources lane: folded or open, and the levels kept when folded. */
  readonly destinations: DestinationsLayout;
  /** The Matrix's Levels panel on Routes and on Salvos: its fold and the levels ticked. */
  readonly matrix: MatrixLayout;
} {
  const view = z
    .object({
      automaticTake: z.boolean().catch(false),
      view: RouterPageViewSchema.catch("patch"),
      tab: RouterPageTabSchema.catch("routes"),
      keyTextNumbers: z.boolean().catch(false),
      destinations: z.unknown().optional(),
      matrix: z.unknown().optional(),
    })
    .catch({
      automaticTake: false,
      view: "patch" as const,
      tab: "routes" as const,
      keyTextNumbers: false,
      destinations: undefined,
      matrix: undefined,
    })
    .parse(value ?? {});
  return {
    automaticTake: view.automaticTake,
    view: view.view,
    tab: view.tab,
    keyTextNumbers: view.keyTextNumbers,
    destinations: readDestinationsLayout(view.destinations),
    matrix: readMatrixLayout(view.matrix),
  };
}

/**
 * A router with several levels reports each level of one take on its own, often a few
 * milliseconds apart, and every report used to send the whole router again: its snapshot and its
 * primary routes, twice or more for a single take. Those are sent once the reports go quiet.
 * Key feedback and route events are not held: they go out as each report arrives.
 */
export const ROUTER_SNAPSHOT_SETTLE: ModuleDataSettle = Object.freeze({
  quietMs: 5,
  maxWaitMs: 20,
});

function routerSnapshotSettle(
  definition: object,
): ModuleDataSettle | undefined {
  const levels = "levels" in definition ? definition.levels : 1;
  return typeof levels === "number" && levels > 1
    ? ROUTER_SNAPSHOT_SETTLE
    : undefined;
}
