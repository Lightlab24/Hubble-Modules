import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import type { ModuleFeedback } from "@hubble/module-sdk";
import { createRouterPageApi } from "../src/frontend/page-client.js";
import { SalvoModel } from "../src/frontend/salvo-client.js";
import type { SalvoDocument } from "../src/salvos.js";
import { cleanups, startRoss } from "./ross-module-harness.js";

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
