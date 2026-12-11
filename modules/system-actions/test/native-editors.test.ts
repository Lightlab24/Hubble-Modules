import { expect, it, vi } from "vitest";
import {
  createModuleHostServices,
  ModuleChoicePageSchema,
  ModuleFeedbackSchema,
  type ModuleChoiceQuery,
  type ModuleContext,
  type ModuleExecutionContext,
} from "@hubble/module-sdk";
import { unavailableKeyboardBridgeResponse } from "@hubble/module-contracts/keyboard";
import { systemDiscovery } from "../src/discovery.js";
import { matrixAction, matrix } from "../src/matrix.js";
import module from "../src/module.js";

const signal = new AbortController().signal;
const query = (provider: string, draft = {}): ModuleChoiceQuery => ({
  version: 2,
  provider,
  draft,
  search: "",
  cursor: null,
  limit: 128,
  requestRevision: 1,
});
const response = () => ({
  ...unavailableKeyboardBridgeResponse(),
  available: true,
  permissionGranted: true,
  errorCode: null,
  message: null,
  applications: [
    { name: "Running app", bundleId: "com.example.running", pid: 5 },
  ],
  installedApplications: [
    { name: "Installed app", bundleId: "com.example.installed", pid: null },
  ],
});
it("owns running versus installed application choices and never sends a command while discovering", async () => {
  const request = vi.fn(async () => response());
  const discover = systemDiscovery(createModuleHostServices(request));
  expect(
    (await discover(query("applications"), { signal })).choices.map(
      (x) => x.id,
    ),
  ).toEqual(["com.example.running"]);
  expect(
    (
      await discover(
        query("applications", { actionType: "open-application" }),
        { signal },
      )
    ).choices.map((x) => x.id),
  ).toEqual(["com.example.running", "com.example.installed"]);
  expect(
    (await discover(query("installed-applications"), { signal })).choices,
  ).toHaveLength(2);
  for (const [method, value] of request.mock.calls as unknown as [
    string,
    { input: { operation: string } },
  ][]) {
    expect(method).toBe("service");
    expect(value.input.operation).toBe("list-applications");
  }
});
it("supplies full menu sources as bounded atomic choices, rejects stale cursors and honours cancellation", async () => {
  const paths = Array.from({ length: 32 }, (_, i) => [
    { title: "File" },
    { title: `Long menu ${String(i)} ${"x".repeat(170)}` },
  ]);
  const request = vi.fn(async () => ({
    ...response(),
    menuCommands: paths.map((path) => ({ path, enabled: true })),
    menuCommandsTruncated: false,
  }));
  const discover = systemDiscovery(createModuleHostServices(request));
  const first = ModuleChoicePageSchema.parse(
    await discover(
      query("menu-commands", { applicationBundleId: "com.example.running" }),
      { signal },
    ),
  );
  expect(first.choices).toHaveLength(25);
  expect(first.choices[0]?.values?.menuPath).toBe(JSON.stringify(paths[0]));
  expect(first.choices[0]?.id.length).toBe(64);
  const secondQuery = {
    ...query("menu-commands", { applicationBundleId: "com.example.running" }),
    cursor: first.nextCursor,
    catalogRevision: first.revision,
  };
  expect((await discover(secondQuery, { signal })).choices).toHaveLength(7);
  expect(request).toHaveBeenCalledTimes(1);
  await expect(
    discover({ ...secondQuery, catalogRevision: "stale" }, { signal }),
  ).rejects.toThrow("changed");
  await expect(
    discover(query("applications"), { signal: AbortSignal.abort() }),
  ).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
});
it("surfaces inaccessible or truncated native menus without executing them or substituting another application", async () => {
  const request = vi.fn(async () => ({
    ...response(),
    menuCommands: [],
    menuCommandsTruncated: true,
  }));
  const discover = systemDiscovery(createModuleHostServices(request));
  await expect(
    discover(
      query("menu-commands", { applicationBundleId: "com.example.running" }),
      { signal },
    ),
  ).rejects.toThrow("too many menu commands to list");
  const denied = systemDiscovery(
    createModuleHostServices(async () => ({
      ...response(),
      errorCode: "keyboard_permission_required",
      message: "Permission is required",
    })),
  );
  await expect(
    denied(
      query("menu-commands", { applicationBundleId: "com.example.running" }),
      { signal },
    ),
  ).rejects.toThrow(
    "Hubble needs Accessibility permission on the service Mac. Allow it in System Settings, then open this list again.",
  );
});
it("maps all Matrix actions into the same validated public executor and keeps unused sources out of the request", async () => {
  const request = vi.fn(async () => ({
    ...response(),
    sent: true,
    completed: true,
  }));
  const context: ModuleContext = {
    instanceId: "fixture",
    scope: {
      kind: "host",
      workspaceId: "11111111-1111-4111-8111-111111111111",
      capabilityId: "system-actions",
    },
    settings: {},
    services: createModuleHostServices(request),
    log() {},
    publishState() {},
    publishFeedback() {},
  };
  const instance = module.createInstance(context);
  const execution: ModuleExecutionContext = {
    executionId: "fixture",
    gesture: "press",
    wrap: false,
    signal,
    log() {},
  };
  await instance.start();
  try {
    for (const actionType of [
      "send-shortcut",
      "activate-application",
      "open-application",
      "select-menu-item",
    ]) {
      const values = {
        actionType,
        target: "global",
        applicationBundleId: "com.example.running",
        key: "KeyB",
        modifiers: "command",
        menuPath: JSON.stringify([{ title: "File" }, { title: "Open" }]),
      };
      expect(
        await instance.execute("matrix", { values }, execution),
      ).toMatchObject({ status: "success" });
    }
    expect(request).toHaveBeenCalledTimes(4);
    expect(matrix.fields.find((field) => field.id === "key")?.shortcut).toEqual(
      { modifiersField: "modifiers" },
    );
    expect(
      matrixAction({
        values: {
          actionType: "open-application",
          applicationBundleId: "com.example.running",
          key: "Unrelated",
        },
      }),
    ).toEqual({
      id: "system.open-application",
      fields: { applicationBundleId: "com.example.running" },
    });
    expect(
      await instance.execute(
        "matrix",
        { values: { actionType: "invalid" } },
        execution,
      ),
    ).toMatchObject({ status: "failure", category: "invalid-config" });
    expect(request).toHaveBeenCalledTimes(4);
  } finally {
    await instance.dispose();
  }
});

it("publishes friendly labels without replacing saved sources or pretending native actions have selected-state feedback", async () => {
  const { systemFeedback } = await import("../src/feedback.js");
  const subscription = {
    id: "matrix",
    fields: {
      values: {
        actionType: "select-menu-item",
        applicationBundleId: "com.example.running",
        menuPath: JSON.stringify([{ title: "File" }, { title: "Open" }]),
      },
    },
  };
  const result = systemFeedback(
    subscription,
    new Map([["com.example.running", "Running app"]]),
  );
  expect(ModuleFeedbackSchema.safeParse(result).success).toBe(true);
  expect(result).toMatchObject({
    state: "inactive",
    fields: subscription.fields,
    appearance: {
      cells: {
        applicationBundleId: { label: "Running app" },
        menuPath: { label: "File > Open" },
      },
    },
  });
  const invalid = systemFeedback(
    {
      id: "matrix",
      fields: {
        values: {
          actionType: "send-shortcut",
          key: "Bogus",
          modifiers: "unknown",
        },
      },
    },
    new Map(),
  );
  expect(invalid.appearance?.cells).toEqual({});
  expect(ModuleFeedbackSchema.safeParse(invalid).success).toBe(true);
});

it("searches the list it already has, and says what to do first when no application is chosen", async () => {
  const request = vi.fn(async () => response());
  const discover = systemDiscovery(createModuleHostServices(request));
  for (const search of ["", "r", "ru", "run"])
    expect(
      (await discover({ ...query("applications"), search }, { signal })).choices,
    ).toHaveLength(1);
  expect(
    (await discover({ ...query("applications"), search: "zzz" }, { signal }))
      .choices,
  ).toEqual([]);
  // Five searches, one read of the service Mac.
  expect(request).toHaveBeenCalledTimes(1);
  await expect(discover(query("menu-commands"), { signal })).rejects.toThrow(
    "Choose an application first.",
  );
  expect(request).toHaveBeenCalledTimes(1);
});

it("answers a row at once from what it knows, then says on the lane what the service Mac lacks", async () => {
  let answer: () => void = () => {};
  let reply: Record<string, unknown> = response();
  const request = vi.fn(
    () =>
      new Promise<Record<string, unknown>>((resolve) => {
        answer = () => resolve(reply);
      }),
  );
  const published: ReturnType<typeof ModuleFeedbackSchema.parse>[] = [];
  const context: ModuleContext = {
    instanceId: "fixture",
    hostFeatures: ["module-matrix-summary-v1"],
    scope: {
      kind: "host",
      workspaceId: "11111111-1111-4111-8111-111111111111",
      capabilityId: "system-actions",
    },
    settings: {},
    services: createModuleHostServices(request as never),
    log() {},
    publishState() {},
    publishFeedback: (value) =>
      void published.push(ModuleFeedbackSchema.parse(value)),
  };
  const instance = module.createInstance(context);
  await instance.start();
  const column = "33333333-3333-4333-8333-333333333333";
  const row = (actionId: string, values: Record<string, unknown>) => ({
    id: "matrix",
    fields: { actionId, actionColumnId: column, values } as never,
  });
  const subscriptions = [
    row(`column-${column}`, {}),
    row("shortcut", { actionType: "send-shortcut", key: "KeyK", modifiers: "command+shift" }),
    row("front", { actionType: "activate-application", applicationBundleId: "com.example.running" }),
    row("gone", { actionType: "activate-application", applicationBundleId: "com.example.gone" }),
  ];
  const lane = () =>
    published.filter((item) => item.fields?.actionId === `column-${column}`).at(-1)
      ?.appearance?.lane;
  try {
    const pending = instance.subscribeFeedback?.(subscriptions, { signal });
    // Before the service Mac has answered: the labels that need no list are already there.
    expect(published).toHaveLength(4);
    expect(
      published.find((item) => item.fields?.actionId === "shortcut")?.appearance?.cells,
    ).toEqual({
      key: { label: "K", color: null },
      modifiers: { label: "Cmd + Shift", color: null },
    });
    expect(lane()).toBeNull();
    answer();
    await pending;
    // The list arrived: the app has its name, and the lane counts the one that is not there.
    expect(published).toHaveLength(8);
    expect(
      published.filter((item) => item.fields?.actionId === "front").at(-1)?.appearance?.cells,
    ).toEqual({ applicationBundleId: { label: "Running app", color: null } });
    expect(lane()).toEqual({ warning: "1 app not found on this Mac" });
    // Within 30 seconds the same rows are answered once, with no new read.
    await instance.subscribeFeedback?.(subscriptions, { signal });
    expect(published).toHaveLength(12);
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    await instance.dispose();
  }

  // No Accessibility permission: the lane says so.
  reply = { ...response(), available: false, permissionGranted: false };
  const denied = module.createInstance(context);
  await denied.start();
  try {
    const pending = denied.subscribeFeedback?.(subscriptions, { signal });
    await Promise.resolve();
    answer();
    await pending;
    expect(lane()).toEqual({ attention: "Accessibility permission needed" });
  } finally {
    await denied.dispose();
  }
});
