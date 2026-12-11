import { randomUUID } from "node:crypto";
import { ActionAbortedError } from "@hubble/module-contracts/execution";
import {
  legacyExecution,
  legacyResult,
} from "@hubble/module-runtime-helpers/legacy";
import {
  hostSupports,
  moduleMatrixColumnActionId,
  type HubbleModule,
  type ModuleFeedbackSubscription,
} from "@hubble/module-sdk";
import {
  GenericHttpConnectionDefinitionSchema,
  GenericHttpDeleteActionDefinitionSchema,
  GenericHttpGetActionDefinitionSchema,
  GenericHttpPatchActionDefinitionSchema,
  GenericHttpPostActionDefinitionSchema,
  GenericHttpPutActionDefinitionSchema,
} from "./config.js";
import { HttpRequestsActionExecutor } from "./http-requests-action-executor.js";
import {
  HttpRequestsClient,
  resolveHttpRequestUrl,
  HTTP_REQUESTS_GLOBAL_CAPACITY,
  HTTP_REQUESTS_PER_ORIGIN_CAPACITY,
} from "./http-requests-client.js";
import { matrixRequest } from "./matrix.js";

const schemas = {
  "generic-http.get": GenericHttpGetActionDefinitionSchema,
  "generic-http.post": GenericHttpPostActionDefinitionSchema,
  "generic-http.put": GenericHttpPutActionDefinitionSchema,
  "generic-http.patch": GenericHttpPatchActionDefinitionSchema,
  "generic-http.delete": GenericHttpDeleteActionDefinitionSchema,
} as const;

export default {
  createInstance(context) {
    if (context.scope.kind !== "connection")
      throw new Error("HTTP requires a connection scope");
    const connection = GenericHttpConnectionDefinitionSchema.parse({
      ...context.settings,
      connectionId: context.scope.connectionId,
      type: "generic-http",
      name: context.settings.name ?? "HTTP Requests",
      enabled: true,
      schemaVersion: 1,
    });
    const client = new HttpRequestsClient();
    const executor = new HttpRequestsActionExecutor([connection], client);
    let started = false;
    // What the lane says: the rows of each column whose last press failed. A request has no
    // lasting state, so this is all the lane can know, and the next good press clears it.
    const failedRows = new Map<string, Set<string>>();
    let columns: readonly ModuleFeedbackSubscription[] = [];
    const publishLanes = () => {
      if (!hostSupports(context, "module-matrix-summary-v1")) return;
      for (const subscription of columns) {
        const failed =
          failedRows.get(String(subscription.fields?.actionColumnId))?.size ?? 0;
        context.publishFeedback({
          ...subscription,
          state: "inactive",
          observedAt: new Date().toISOString(),
          appearance: {
            lane:
              failed === 0
                ? null
                : {
                    attention:
                      failed === 1
                        ? "1 request failed"
                        : `${failed} requests failed`,
                  },
          },
        });
      }
    };
    /** Notes how a row's press ended, and says so on its lane when that changes. */
    const settle = <const Result extends { status: string }>(
      row: { actionId?: unknown; actionColumnId?: unknown },
      result: Result,
    ): Result => {
      if (typeof row.actionId !== "string" || typeof row.actionColumnId !== "string")
        return result;
      const rows = failedRows.get(row.actionColumnId) ?? new Set<string>();
      const before = rows.size;
      if (result.status === "success") rows.delete(row.actionId);
      else rows.add(row.actionId);
      failedRows.set(row.actionColumnId, rows);
      if (rows.size !== before) publishLanes();
      return result;
    };
    return {
      start() {
        started = true;
        context.publishState({
          phase: "ready",
          message: "Ready. Each press sends one request.",
          observedAt: new Date().toISOString(),
          values: {},
        });
      },
      subscribeFeedback(subscriptions) {
        const isColumn = (subscription: ModuleFeedbackSubscription) =>
          typeof subscription.fields?.actionColumnId === "string" &&
          subscription.fields.actionId ===
            moduleMatrixColumnActionId(subscription.fields.actionColumnId);
        columns = subscriptions.filter(isColumn);
        // A column that is gone takes its failed rows with it.
        const kept = new Set(
          subscriptions.map((item) => String(item.fields?.actionColumnId)),
        );
        for (const id of failedRows.keys()) if (!kept.has(id)) failedRows.delete(id);
        const lanes = hostSupports(context, "module-matrix-summary-v1");
        for (const subscription of subscriptions)
          if (!lanes || !isColumn(subscription))
            context.publishFeedback({
              ...subscription,
              state: "inactive",
              observedAt: new Date().toISOString(),
            });
        publishLanes();
      },
      async execute(id, fields, execution) {
        const row = { actionId: fields.actionId, actionColumnId: fields.actionColumnId };
        if (id === "matrix") {
          try {
            const request = matrixRequest(fields);
            id = request.id;
            fields = request.fields;
          } catch (error) {
            return {
              status: "failure",
              category: "invalid-config",
              message:
                error instanceof Error
                  ? error.message
                  : "This row cannot be read. Check its Method and Request Target.",
            };
          }
        }
        if (!started)
          return {
            status: "failure",
            category: "unavailable",
            message:
              "HTTP Requests is not running. Turn its connection on in Module Connections.",
          };
        const schema = Object.hasOwn(schemas, id)
          ? schemas[id as keyof typeof schemas]
          : undefined;
        if (!schema)
          return {
            status: "failure",
            category: "invalid-config",
            message: "This row has a method HTTP Requests does not know. Choose its Method again.",
          };
        const action = schema.safeParse({
          actionId: randomUUID(),
          actionColumnId: randomUUID(),
          enabled: true,
          ...fields,
          type: id,
          connectionId: connection.connectionId,
          interaction: execution.gesture,
          wrap: execution.wrap,
        });
        if (!action.success)
          return {
            status: "failure",
            category: "invalid-config",
            message:
              "This row is not complete. Check Request Target, Headers, Body and Content Type.",
          };
        if (!context.services)
          return {
            status: "failure",
            category: "unavailable",
            message:
              "Hubble could not make room for this request. Restart Hubble if it repeats.",
          };
        let origin: string;
        try {
          origin = resolveHttpRequestUrl(
            connection.baseUrl,
            action.data.requestTarget,
          ).origin;
        } catch {
          return settle(row, {
            status: "failure",
            category: "invalid-config",
            code: "generic_http_invalid_target",
            message:
              "The request address is not valid. Check the Request Target cell and this connection's Base URL.",
          });
        }
        execution.log({
          level: "debug",
          stage: "dispatch",
          message: "Validated request passed to HTTP client",
        });
        let leaseId: string | undefined;
        try {
          const reservation = await context.services.request(
            "resources",
            1,
            {
              method: "acquire",
              ttlMs: connection.requestTimeoutMs + 1000,
              claims: [
                { key: "requests", limit: HTTP_REQUESTS_GLOBAL_CAPACITY },
                {
                  key: `origin:${origin}`,
                  limit: HTTP_REQUESTS_PER_ORIGIN_CAPACITY,
                },
              ],
            },
            execution.signal,
          );
          if (!reservation?.granted)
            return {
              status: "failure",
              category: "rejected",
              code: "generic_http_capacity_exceeded",
              message: "Too many requests are still waiting. Try again in a moment.",
            };
          leaseId = reservation.leaseId;
          const sent = await executor.execute(
            action.data,
            legacyExecution(execution),
          );
          const result = legacyResult(sent, "response");
          // Say what was answered. A DELETE answer is not checked, so a 404 or 500 there is
          // still a sent request, and the line must not call it a successful response.
          if (result.status === "success" && sent.statusCode !== undefined) {
            const method = id.slice("generic-http.".length).toUpperCase();
            const good = sent.statusCode >= 200 && sent.statusCode < 400;
            result.evidence = {
              ...result.evidence,
              summary:
                method === "DELETE" && !good
                  ? `DELETE answered ${sent.statusCode}. DELETE answers are not checked.`
                  : `${method} answered ${sent.statusCode}`,
            };
          }
          settle(row, result);
          execution.log({
            level: result.status === "success" ? "info" : "error",
            stage: result.status === "success" ? "response" : "request-failed",
            message:
              result.status === "success"
                ? result.evidence.summary
                : result.message,
          });
          return result;
        } catch (error) {
          if (error instanceof ActionAbortedError)
            return {
              status: "failure",
              category: "cancelled",
              message:
                "HTTP request cancelled; dispatched work is not replayed",
            };
          execution.log({
            level: "error",
            stage: "request-failed",
            message: String(error),
          });
          return settle(row, {
            status: "failure",
            category: "internal",
            message:
              "The request could not be sent. Press again; if it repeats, restart Hubble.",
          });
        } finally {
          if (leaseId) {
            try {
              await context.services.request("resources", 1, {
                method: "release",
                leaseId,
              });
            } catch {
              context.log({
                level: "error",
                stage: "resource-release",
                message:
                  "Request finished; host operation cleanup will release its capacity",
              });
            }
          }
        }
      },
      dispose() {
        started = false;
        client.stop();
      },
    };
  },
} satisfies HubbleModule;
