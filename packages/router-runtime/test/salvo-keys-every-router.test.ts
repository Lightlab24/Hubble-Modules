import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import type { ModuleFeedback } from "@hubble/module-sdk";
import { routerMatrix, routerMatrixAction } from "../src/matrix.js";
import type { SalvoDocument } from "../src/salvos.js";
import { startRouter, type HarnessRouterType } from "./ross-module-harness.js";

/*
 * A Button Matrix key recalls a Hubble salvo on KUMO, Videohub and Quartz the way Ultrix's
 * "Recall Salvo" key does: per routing group, at once with Automatic Take on, held for the
 * group's Take with it off, lit while the router has the whole salvo. KUMO's and Quartz's key
 * for the router's own numbered salvo stays as it was. Each runs on its module's Simulated router.
 */

const ROUTERS: readonly [HarnessRouterType, number][] = [
  ["aja-kumo", 1],
  ["blackmagic-videohub", 1],
  ["evertz-quartz", 4],
];

function lastFeedback(feedback: readonly ModuleFeedback[], key: string) {
  return [...feedback].reverse().find((item) => (item as { key?: string }).key === key);
}

async function saveShowOpen(router: Awaited<ReturnType<typeof startRouter>>, levels: number) {
  const salvoId = randomUUID();
  const all = Array.from({ length: levels }, (_, index) => index + 1);
  await router.call("edit-salvos", [
    { type: "add-salvo", salvoId, name: "Show open" },
    {
      type: "set-sources",
      salvoId,
      changes: [
        { target: { destination: 3, newRowId: randomUUID() }, levels: all, source: 9 },
        { target: { destination: 4, newRowId: randomUUID() }, levels: [1], source: 10 },
      ],
    },
  ]);
  return salvoId;
}

it.each(ROUTERS)("%s: the key's Action list offers Recall Salvo in each group, beside the router's own", (type) => {
  const matrix = routerMatrix(type);
  const action = matrix.fields.find((field) => field.id === "actionType")!;
  const labels = Object.fromEntries((action.choices ?? []).map((choice) => [choice.value, choice.label]));
  expect(labels["recall-hubble-salvo"]).toBe("Recall Salvo");
  if (type === "blackmagic-videohub") expect(labels["recall-salvo"]).toBeUndefined();
  else expect(labels["recall-salvo"]).toBe("Recall Router Salvo");
  // The salvo is picked by name in SRC / DST, as on Ultrix.
  const value = matrix.fields.find((field) => field.id === "actionValue")!;
  expect(value.enabledWhen?.[0]?.values).toContain("recall-hubble-salvo");
});

it.each([
  ["aja-kumo", 8],
  ["evertz-quartz", 32],
] as const)("%s: a saved router salvo key still recalls the router's own number", (type, maximum) => {
  const contextId = randomUUID();
  const fields = { contextId, values: { actionType: "recall-salvo", actionValue: maximum } };
  expect(routerMatrixAction(type, fields as never, { levels: 4 })).toEqual({
    id: `${type}.recall-salvo`,
    fields: { moduleConnectionId: contextId, salvo: maximum },
  });
  expect(() =>
    routerMatrixAction(
      type,
      { contextId, values: { actionType: "recall-salvo", actionValue: maximum + 1 } } as never,
      { levels: 4 },
    ),
  ).toThrow();
});

it.each(ROUTERS)(
  "%s: with Automatic Take on, a salvo key recalls the Hubble salvo at once and lights while the router has it",
  async (type, levels) => {
    const router = await startRouter(type, { automaticTake: true });
    const salvoId = await saveShowOpen(router, levels);
    // Saving routes nothing.
    expect(router.route(3, 1)).toBe(3);
    const key = { actionType: "recall-hubble-salvo", actionGroup: router.groupId, actionValue: salvoId };
    await router.instance.subscribeFeedback!(
      [{ id: "matrix", key: "salvo-key", fields: router.matrixFields(key) } as never],
      { signal: new AbortController().signal },
    );
    await vi.waitFor(() =>
      expect(lastFeedback(router.feedback, "salvo-key")).toMatchObject({
        state: "inactive",
        appearance: { cells: { actionValue: { label: "Show open" } } },
      }),
    );
    expect(await router.execute(key)).toMatchObject({ status: "success" });
    await vi.waitFor(() => {
      for (let level = 1; level <= levels; level++) expect(router.route(3, level)).toBe(9);
      expect(router.route(4, 1)).toBe(10);
    });
    // Routes the salvo doesn't name stay where they were.
    expect(router.route(5, 1)).toBe(5);
    await vi.waitFor(() =>
      expect(lastFeedback(router.feedback, "salvo-key")).toMatchObject({
        state: "active",
        appearance: {
          backgroundColor: "#37A65B",
          cells: { actionType: { label: "Recall Salvo — Stage Left" }, actionValue: { label: "Show open" } },
        },
      }),
    );
  },
);

it.each(ROUTERS)(
  "%s: with Automatic Take off, a salvo key holds the salvo for its group's Take, and a typed name works",
  async (type, levels) => {
    const router = await startRouter(type, { automaticTake: false });
    await saveShowOpen(router, levels);
    const key = { actionType: "recall-hubble-salvo", actionGroup: router.groupId, actionValue: "show open" };
    await router.instance.subscribeFeedback!(
      [{ id: "matrix", key: "salvo-key", fields: router.matrixFields(key) } as never],
      { signal: new AbortController().signal },
    );
    expect(await router.execute(key)).toMatchObject({ status: "success" });
    // Held, not sent: the key shows the held amber.
    expect(router.route(3, 1)).toBe(3);
    await vi.waitFor(() =>
      expect(lastFeedback(router.feedback, "salvo-key")?.appearance?.backgroundColor).toBe("#FFC654"),
    );
    expect(await router.execute({ actionType: "take", actionGroup: router.groupId })).toMatchObject({
      status: "success",
    });
    await vi.waitFor(() => expect(router.route(3, 1)).toBe(9));
    await vi.waitFor(() =>
      expect(lastFeedback(router.feedback, "salvo-key")).toMatchObject({ state: "active" }),
    );
  },
);

it.each(ROUTERS)("%s: a salvo key for a salvo that is gone fails with its name", async (type) => {
  const router = await startRouter(type, { automaticTake: true });
  const result = await router.execute({
    actionType: "recall-hubble-salvo",
    actionGroup: router.groupId,
    actionValue: "Break",
  });
  expect(result).toMatchObject({ status: "failure" });
  expect(JSON.stringify(result)).toContain("No salvo called Break");
});

it.each(ROUTERS)("%s: the Button Matrix lists Hubble's salvos by name for the key", async (type, levels) => {
  const router = await startRouter(type);
  const salvoId = await saveShowOpen(router, levels);
  const page = await router.instance.discoverChoices!(
    {
      provider: "matrix-value",
      draft: { actionType: "recall-hubble-salvo", contextId: randomUUID() },
      search: "",
      cursor: null,
      limit: 50,
    } as never,
    { signal: new AbortController().signal } as never,
  );
  expect(page.choices).toEqual([{ id: salvoId, label: "Show open" }]);
  const actions = await router.instance.discoverChoices!(
    {
      provider: "matrix-actions",
      draft: { contextId: (router.matrixFields({}) as { contextId: string }).contextId },
      search: "salvo",
      cursor: null,
      limit: 50,
    } as never,
    { signal: new AbortController().signal } as never,
  );
  expect(actions.choices.map((choice) => choice.label)).toEqual([
    "Recall Salvo — Stage Left",
    ...(type === "blackmagic-videohub" ? [] : ["Recall Router Salvo"]),
  ]);
});

it("evertz-quartz: a salvo key whose route the router refuses fails, as Recall Salvo keys do today", async () => {
  const router = await startRouter("evertz-quartz", { automaticTake: true });
  const salvoId = await saveShowOpen(router, 4);
  const manager = router.manager as unknown as {
    setDestinationLock(connectionId: string, destination: number, locked: boolean): Promise<void>;
  };
  await manager.setDestinationLock(router.connectionId, 4, true);
  const result = await router.execute({
    actionType: "recall-hubble-salvo",
    actionGroup: router.groupId,
    actionValue: salvoId,
  });
  expect(result).toMatchObject({ status: "failure" });
  expect(JSON.stringify(result)).toContain(
    "Show open was only partly recalled: destination 4 failed because the router refused it",
  );
  // The saved salvo is untouched.
  expect((router.store.value("router-salvos") as SalvoDocument).salvos[0]?.name).toBe("Show open");
});

