import { createServer } from "node:http";
import { expect, it, vi } from "vitest";
import {
  ModuleFeedbackSchema,
  moduleMatrixMatches,
  parseModuleMatrixValue,
  resolveModuleMatrix,
  resolveModuleMatrixField,
  type ModuleContext,
  type ModuleValues,
} from "@hubble/module-sdk";
import module from "../src/module.js";
import { matrix } from "../src/matrix.js";

it("leaves blank selectors unconfigured and retains validation for nonblank drafts", () => {
  // Each way to open a feed takes its feed in the shared Value cell (field feedNumber).
  const value = matrix.fields.find((item) => item.id === "feedNumber")!;
  for (const [command, valid, invalid] of [
    ["select-feed-number", 4, 0],
    ["select-feed-id", -5, 0.5],
    ["select-feed", "Camera 1", "x".repeat(4097)],
  ] as const) {
    const values = { actionType: command, feedNumber: null, feedId: null, cameraId: null };
    const field = resolveModuleMatrixField(value, values);
    // Blank reads as empty either way; the row reads both as no feed.
    expect(["", null]).toContain(parseModuleMatrixValue(field, ""));
    expect(moduleMatrixMatches(matrix.inactiveWhen, values)).toBe(true);
    expect(moduleMatrixMatches(matrix.inactiveWhen, { ...values, feedNumber: "" })).toBe(true);
    expect(moduleMatrixMatches(matrix.inactiveWhen, { ...values, feedNumber: valid })).toBe(false);
    expect(parseModuleMatrixValue(field, valid)).toBe(valid);
    expect(() => parseModuleMatrixValue(field, invalid)).toThrow();
  }
  // A row saved before the cell was shared kept its feed ID or camera ID in a cell of its own.
  for (const [selected, older] of [["feedId", -5], ["cameraId", "Camera 1"]] as const)
    expect(
      moduleMatrixMatches(matrix.inactiveWhen, {
        actionType: selected === "feedId" ? "select-feed-id" : "select-feed",
        feedNumber: "",
        feedId: null,
        cameraId: null,
        [selected]: older,
      }),
    ).toBe(false);
});

it("runs all package-owned Matrix selectors against an older Studio without a host action adapter", async () => {
  const requests: URL[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    response.setHeader("content-type", "application/json");
    if (request.method === "GET" && url.pathname === "/api/openapi") {
      response.end(
        JSON.stringify({
          info: { version: "1.0.0" },
          paths: {
            "/api/control/feed": {
              post: {
                parameters: [
                  ["camera_id", "string"],
                  ["feed_number", "integer"],
                  ["feed_id", "integer"],
                ].map(([name, type]) => ({
                  name,
                  in: "query",
                  required: false,
                  schema: { type },
                })),
              },
            },
          },
        }),
      );
      return;
    }
    if (request.method !== "POST" || url.pathname !== "/api/control/feed") {
      response.writeHead(404).end("{}");
      return;
    }
    requests.push(url);
    response.end(JSON.stringify({ status: "ok" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Missing fixture listener");
  const publishState = vi.fn();
  const publishFeedback = vi.fn((value) => ModuleFeedbackSchema.parse(value));
  const context: ModuleContext = {
    instanceId: "cyan-matrix-test",
    scope: {
      kind: "connection",
      workspaceId: "11111111-1111-4111-8111-111111111111",
      connectionId: "22222222-2222-4222-8222-222222222222",
    },
    settings: { host: "127.0.0.1", port: address.port, requestTimeoutMs: 1000 },
    log() {},
    publishEvent() {},
    publishState,
    publishFeedback,
  };
  const instance = module.createInstance(context);
  const execution = {
    executionId: "matrix-test",
    gesture: "press" as const,
    wrap: false,
    signal: new AbortController().signal,
    log() {},
  };
  try {
    await instance.start();
    await vi.waitFor(() =>
      expect(publishState).toHaveBeenCalledWith(
        expect.objectContaining({ phase: "ready" }),
      ),
    );
    // The feed in the shared Value cell, then in the cell an older row kept it in.
    for (const [command, field, value] of [
      ["select-feed-number", "feedNumber", 4],
      ["select-feed-id", "feedNumber", -5],
      ["select-feed", "feedNumber", "CAM / A+B?"],
      ["select-feed-id", "feedId", -6],
      ["select-feed", "cameraId", "CAM 2"],
    ] as const) {
      const resolved = resolveModuleMatrix(matrix, {
        "column.commandId": command,
      });
      expect(
        resolved.fields.find((item) => item.id === "actionType")?.default,
      ).toBe(command);
      expect(
        await instance.execute(
          "matrix",
          {
            values: {
              actionType: command,
              enabled: true,
              cameraId: "unused",
              feedId: 99,
              feedNumber: null,
              ...(field === "feedNumber" ? { cameraId: null, feedId: null } : {}),
              [field]: value,
            },
          },
          execution,
        ),
      ).toMatchObject({ status: "success" });
    }
    expect(requests.map((url) => [...url.searchParams.entries()])).toEqual([
      [["feed_number", "4"]],
      [["feed_id", "-5"]],
      [["camera_id", "CAM / A+B?"]],
      [["feed_id", "-6"]],
      [["camera_id", "CAM 2"]],
    ]);
    await instance.subscribeFeedback?.(
      [{ id: "matrix", fields: { actionId: "observe" } }],
      {
        signal: execution.signal,
      },
    );
    expect(publishFeedback).toHaveBeenCalledWith(
      expect.objectContaining({ id: "matrix", state: "inactive" }),
    );
    expect(requests).toHaveLength(5);
    const invalid: ModuleValues[] = [
      { actionType: "select-feed-number", feedNumber: 0 },
      { actionType: "select-feed-id", feedId: 0.5 },
      { actionType: "select-feed-id", feedNumber: 0.5 },
      { actionType: "select-feed", cameraId: "" },
      { actionType: "unknown" },
    ];
    for (const values of invalid)
      expect(
        await instance.execute("matrix", { values }, execution),
      ).toMatchObject({
        status: "failure",
        category: "invalid-config",
      });
    expect(requests).toHaveLength(5);
  } finally {
    await instance.dispose();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
