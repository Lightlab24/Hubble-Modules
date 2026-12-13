import { randomUUID } from "node:crypto";
import { KeyboardBridgeResponseSchema } from "@hubble/module-contracts/keyboard";
import { legacyExecution } from "@hubble/module-runtime-helpers/legacy";
import { matrix, matrixAction } from "./matrix.js";
import { systemFeedback } from "./feedback.js";
import { systemDiscovery } from "./discovery.js";
import {
  ModuleHostServiceRequests,
  hostSupports,
  moduleMatrixColumnActionId,
} from "@hubble/module-sdk";
import type {
  HubbleModule,
  ModuleFeedbackSubscription,
  ModuleValues,
} from "@hubble/module-sdk";
import {
  ActionDefinitionSchema,
  ConnectionDefinitionsSchema,
} from "./config.js";
import { KeyboardActionExecutor } from "./keyboard-action-executor.js";

export default {
  createInstance(context) {
    if (
      context.scope.kind !== "host" ||
      context.scope.capabilityId !== "system-actions"
    )
      throw new Error("System actions require their host capability scope");
    if (!context.services)
      throw new Error("Native host services are unavailable");
    const discover = systemDiscovery(context.services);
    let feedbackEpoch = 0,
      applicationReadAt = 0;
    let applications = new Map<string, string>();
    // What the last read of the application list said about the service Mac itself.
    // Unknown until one has answered, and a lane says nothing while it is unknown.
    let bridge: { available: boolean; permissionGranted: boolean } | undefined;
    /** What a lane says: the service Mac's state first, then apps its rows name that are not there. */
    const laneState = (
      column: ModuleFeedbackSubscription,
      subscriptions: readonly ModuleFeedbackSubscription[],
    ) => {
      if (!bridge) return null;
      if (!bridge.permissionGranted)
        return { attention: "Accessibility permission needed" };
      if (!bridge.available)
        return { attention: "System actions unavailable on this Mac" };
      if (!applications.size) return null;
      const missing = new Set<string>();
      for (const row of subscriptions) {
        if (row === column || row.fields?.actionColumnId !== column.fields?.actionColumnId)
          continue;
        const values = row.fields?.values as ModuleValues | undefined;
        const bundle = values?.applicationBundleId;
        const uses =
          values?.enabled !== false &&
          (values?.actionType !== "send-shortcut" ||
            values?.target === "application");
        if (uses && typeof bundle === "string" && bundle && !applications.has(bundle))
          missing.add(bundle);
      }
      return missing.size
        ? {
            warning:
              missing.size === 1
                ? "1 app not found on this Mac"
                : `${missing.size} apps not found on this Mac`,
          }
        : null;
    };
    const publishAll = (subscriptions: readonly ModuleFeedbackSubscription[]) => {
      const lanes = hostSupports(context, "module-matrix-summary-v1");
      for (const subscription of subscriptions) {
        const fields = subscription.fields;
        if (
          lanes &&
          typeof fields?.actionColumnId === "string" &&
          fields.actionId === moduleMatrixColumnActionId(fields.actionColumnId)
        )
          context.publishFeedback({
            ...subscription,
            state: "inactive",
            observedAt: new Date().toISOString(),
            appearance: { lane: laneState(subscription, subscriptions) },
          });
        else context.publishFeedback(systemFeedback(subscription, applications));
      }
    };
    const executor = new KeyboardActionExecutor(
      ConnectionDefinitionsSchema.parse(context.settings.connections ?? []),
      async (request) => {
        return KeyboardBridgeResponseSchema.parse(
          await context.services!.request(
            "keyboard",
            1,
            ModuleHostServiceRequests.keyboard.parse(request),
          ),
        );
      },
    );
    return {
      start() {
        context.publishState({
          phase: "ready",
          message: null,
          observedAt: new Date().toISOString(),
          values: {},
        });
      },
      discoverChoices: discover,
      async subscribeFeedback(subscriptions, { signal }) {
        const epoch = ++feedbackEpoch;
        // Answer first, from what is already known: the shortcut, modifier and menu labels
        // need no application list, and an edited row shows its saved text until answered.
        publishAll(subscriptions);
        if (!subscriptions.length || Date.now() - applicationReadAt <= 30000)
          return;
        const before = JSON.stringify([[...applications], bridge]);
        try {
          const response = await context.services!.request(
            "keyboard",
            1,
            { operation: "list-applications" },
            signal,
          );
          if (epoch !== feedbackEpoch || signal.aborted) return;
          bridge = {
            available: response.available,
            permissionGranted: response.permissionGranted,
          };
          if (response.available) {
            applications = new Map(
              [
                ...response.applications,
                ...(response.installedApplications ?? []),
              ].map((app) => [app.bundleId, app.name]),
            );
            applicationReadAt = Date.now();
          }
        } catch {
          /* Keep local labels and saved values when native discovery is unavailable. */
          if (epoch !== feedbackEpoch || signal.aborted) return;
          bridge = { available: false, permissionGranted: true };
        }
        // Publish again only when the names or the service Mac's state changed.
        if (JSON.stringify([[...applications], bridge]) !== before)
          publishAll(subscriptions);
      },
      async execute(id, fields, execution) {
        if (id === matrix.actionId) {
          try {
            const mapped = matrixAction(fields);
            id = mapped.id;
            fields = mapped.fields;
          } catch (error) {
            return {
              status: "failure",
              category: "invalid-config",
              message:
                error instanceof Error
                  ? error.message
                  : "Choose an action for this row.",
            };
          }
        }
        // A row that is not complete fails in a sentence, never with a schema's report.
        const parsed = ActionDefinitionSchema.safeParse({
          actionId: randomUUID(),
          actionColumnId: randomUUID(),
          enabled: true,
          connectionId: null,
          ...fields,
          ...(id === "system.select-menu-item" &&
          typeof fields.menuPath === "string" &&
          !fields.menuPath.trim().startsWith("[")
            ? {
                menuPath: JSON.stringify(
                  fields.menuPath
                    .split(">")
                    .map((title) => ({ title: title.trim() })),
                ),
              }
            : {}),
          type: id,
          interaction: execution.gesture,
          wrap: execution.wrap,
        });
        if (!parsed.success)
          return {
            status: "failure",
            category: "invalid-config",
            message:
              "This row is not complete. Check its Application, Shortcut or Menu Command.",
          };
        const action = parsed.data;
        if (
          action.type !== "keyboard.send-shortcut" &&
          action.type !== "system.activate-application" &&
          action.type !== "system.open-application" &&
          action.type !== "system.select-menu-item"
        )
          return {
            status: "failure",
            category: "invalid-config",
            message:
              "This row's action is not one System Actions can run. Choose the action again.",
          };
        const result = await executor.execute(
          action,
          legacyExecution(execution),
        );
        if (result.outcome === "failure")
          return {
            status: "failure",
            category: "rejected",
            code: result.errorCode,
            message: result.errorMessage,
          };
        execution.log({
          level: "info",
          stage: "native-response",
          message: "The service Mac did what the row asked",
        });
        return {
          status: "success",
          evidence: {
            kind: "response",
            summary: "The service Mac did what the row asked",
          },
        };
      },
      dispose() {
        feedbackEpoch++;
        applications.clear();
      },
    };
  },
} satisfies HubbleModule;
