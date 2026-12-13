import { createServer } from "node:http";
import { expect, it, vi } from "vitest";
import {
  ModuleFeedbackSchema,
  resolveModuleMatrix,
  type ModuleContext,
  type ModuleInstance,
} from "@hubble/module-sdk";
import module from "../src/module.js";
import { matrix } from "../src/matrix.js";
import { resourceFixture } from "./resource-fixture.js";

it("executes every Matrix method with its body and headers using the public module alone", async () => {
  const received: { method: string; body: string; marker?: string }[] = [];
  const server = createServer((request, response) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      body += chunk;
    });
    request.on("end", () => {
      received.push({
        method: request.method ?? "",
        body,
        marker: request.headers["x-module"] as string,
      });
      response.end("accepted");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Missing fixture listener");
  const publishFeedback = vi.fn((value) => ModuleFeedbackSchema.parse(value));
  const resources = resourceFixture();
  const context: ModuleContext = {
    instanceId: "matrix-test",
    services: resources.services,
    scope: {
      kind: "connection",
      workspaceId: "11111111-1111-4111-8111-111111111111",
      connectionId: "22222222-2222-4222-8222-222222222222",
    },
    settings: {
      name: "Fixture",
      baseUrl: `http://127.0.0.1:${address.port}`,
      targetScope: "loopback",
      requestTimeoutMs: 1000,
    },
    log() {},
    publishState() {},
    publishFeedback,
  };
  const instance: ModuleInstance = module.createInstance(context);
  const execution = {
    executionId: "matrix-test",
    gesture: "press" as const,
    wrap: false,
    signal: new AbortController().signal,
    log() {},
  };
  try {
    await instance.start();
    for (const method of ["get", "post", "put", "patch", "delete"]) {
      const resolved = resolveModuleMatrix(matrix, {
        "column.commandId": method,
      });
      expect(
        resolved.fields.find((field) => field.id === "actionType")?.default,
      ).toBe(method);
      const result = await instance.execute(
        "matrix",
        {
          actionId: `row-${method}`,
          actionColumnId: "33333333-3333-4333-8333-333333333333",
          values: {
            enabled: true,
            actionType: method,
            requestTarget: "/test",
            header: '{"X-Module":"public"}',
            body: '{"camera":2}',
            contenttype: "application/json",
          },
        },
        execution,
      );
      expect(result, JSON.stringify(result)).toMatchObject({
        status: "success",
      });
    }
    expect(received).toEqual(
      ["GET", "POST", "PUT", "PATCH", "DELETE"].map((method) => ({
        method,
        body: method === "GET" ? "" : '{"camera":2}',
        marker: "public",
      })),
    );
    expect(resources.requests).toHaveLength(10);
    expect(resources.requests[0]).toMatchObject({
      method: "acquire",
      claims: [
        { key: "requests", limit: 32 },
        { key: `origin:http://127.0.0.1:${address.port}`, limit: 4 },
      ],
    });
    resources.deny();
    expect(
      await instance.execute(
        "matrix",
        { values: { actionType: "get", requestTarget: "/denied" } },
        execution,
      ),
    ).toMatchObject({
      status: "failure",
      code: "generic_http_capacity_exceeded",
    });
    expect(received).toHaveLength(5);
    const count = received.length;
    await instance.subscribeFeedback?.(
      [{ id: "matrix", fields: { actionId: "observe" } }],
      {
        signal: execution.signal,
      },
    );
    expect(received).toHaveLength(count);
    expect(publishFeedback).toHaveBeenCalledWith(
      expect.objectContaining({ id: "matrix", state: "inactive" }),
    );
    await expect(
      instance.execute(
        "matrix",
        { values: { actionType: "unsupported" } },
        execution,
      ),
    ).resolves.toMatchObject({ status: "failure", category: "invalid-config" });
    expect(received).toHaveLength(count);
  } finally {
    await instance.dispose();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

it("says what the endpoint answered, and marks the lane until the row's next good press", async () => {
  const server = createServer((request, response) => {
    response.statusCode = request.url === "/missing" ? 404 : 200;
    response.end("answered");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Missing fixture listener");
  const published: ReturnType<typeof ModuleFeedbackSchema.parse>[] = [];
  const column = "33333333-3333-4333-8333-333333333333";
  const context: ModuleContext = {
    instanceId: "lane-test",
    services: resourceFixture().services,
    hostFeatures: ["module-matrix-summary-v1"],
    scope: {
      kind: "connection",
      workspaceId: "11111111-1111-4111-8111-111111111111",
      connectionId: "22222222-2222-4222-8222-222222222222",
    },
    settings: {
      name: "Fixture",
      baseUrl: `http://127.0.0.1:${address.port}`,
      requestTimeoutMs: 1000,
    },
    log() {},
    publishState() {},
    publishFeedback: (value) =>
      void published.push(ModuleFeedbackSchema.parse(value)),
  };
  const instance: ModuleInstance = module.createInstance(context);
  const execution = {
    executionId: "lane-test",
    gesture: "press" as const,
    wrap: false,
    signal: new AbortController().signal,
    log() {},
  };
  const press = (
    actionId: string,
    actionType: string,
    requestTarget: string,
    header = "",
  ) =>
    instance.execute(
      "matrix",
      {
        actionId,
        actionColumnId: column,
        values: { actionType, requestTarget, header },
      },
      execution,
    );
  const lane = () =>
    published
      .filter((item) => item.fields?.actionId === `column-${column}`)
      .at(-1)?.appearance?.lane;
  try {
    await instance.start();
    await instance.subscribeFeedback?.(
      [
        { id: "matrix", fields: { actionId: `column-${column}`, actionColumnId: column } },
        { id: "matrix", fields: { actionId: "row-a", actionColumnId: column } },
      ],
      { signal: execution.signal },
    );
    expect(lane()).toBeNull();
    expect(published.find((item) => item.fields?.actionId === "row-a")).toMatchObject({
      state: "inactive",
    });

    expect(await press("row-a", "get", "/ok")).toMatchObject({
      status: "success",
      evidence: { summary: "GET answered 200" },
    });
    expect(lane()).toBeNull();

    expect(await press("row-a", "get", "/missing")).toMatchObject({
      status: "failure",
      code: "generic_http_rejected",
      message: "The endpoint answered 404.",
    });
    expect(lane()).toEqual({ attention: "1 request failed" });

    expect(await press("row-b", "post", "/ok", "[1]")).toMatchObject({
      status: "failure",
      message:
        'Headers must be a JSON object, such as {"Authorization": "Bearer abc"}. Check the Headers cell.',
    });
    expect(lane()).toEqual({ attention: "2 requests failed" });

    // A DELETE answer is not checked: the press is sent, and the line says what came back.
    expect(await press("row-b", "delete", "/missing")).toMatchObject({
      status: "success",
      evidence: {
        summary: "DELETE answered 404. DELETE answers are not checked.",
      },
    });
    expect(lane()).toEqual({ attention: "1 request failed" });
    const before = published.length;
    expect(await press("row-a", "get", "/ok")).toMatchObject({ status: "success" });
    expect(lane()).toBeNull();
    // Nothing more is published while nothing changes.
    await press("row-a", "get", "/ok");
    expect(published.length).toBe(before + 1);
  } finally {
    await instance.dispose();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
