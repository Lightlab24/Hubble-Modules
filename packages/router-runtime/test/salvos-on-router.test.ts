import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { QuartzSalvoMemory, quartzSalvoStoreSteps } from "../src/quartz-salvos.js";
import {
  applySalvoEdits,
  PageSalvoEditsSchema,
  readSalvoDocument,
  salvoRoutesKey,
  type SalvoDocument,
} from "../src/salvos.js";
import { startRouter, type HarnessRouterType } from "./ross-module-harness.js";

/*
 * "Also on router": a Hubble salvo stored in the router's own salvo memory, where the router's
 * published protocol documents how (Quartz, Evertz AN65 rev 1.4 section 3.11), on the Quartz
 * module's Simulated router. KUMO, Videohub and Ultrix offer nothing.
 */

const salvo = (id = randomUUID(), name = "Show open") => ({
  id,
  name,
  rows: [
    { id: randomUUID(), destination: 3, routes: [{ level: 1, source: 9 }, { level: 2, source: 9 }] },
    { id: randomUUID(), destination: 4, routes: [{ level: 1, source: 10 }] },
  ],
});

it("an older document reads as nothing kept on the router, and an unreadable note never costs the salvos", () => {
  const older = { salvos: [salvo()] };
  expect(readSalvoDocument(older)).toEqual(older);
  const broken = readSalvoDocument({ salvos: [salvo()], onRouter: [{ salvoId: "x", routerSalvo: 0 }] });
  expect(broken.salvos).toHaveLength(1);
  expect(broken.onRouter).toBeUndefined();
});

it("a note follows its salvo: storing displaces another salvo's copy at that number, and Delete drops it", () => {
  const a = salvo(randomUUID(), "A");
  const b = salvo(randomUUID(), "B");
  let document: SalvoDocument = readSalvoDocument({ salvos: [a, b], future: { kept: 1 } });
  document = applySalvoEdits(document, [
    { type: "keep-on-router", salvoId: a.id, routerSalvo: 10, routes: salvoRoutesKey(a) },
  ]);
  expect(document.onRouter).toEqual([{ salvoId: a.id, routerSalvo: 10, routes: salvoRoutesKey(a) }]);
  document = applySalvoEdits(document, [
    { type: "keep-on-router", salvoId: b.id, routerSalvo: 10, routes: salvoRoutesKey(b) },
  ]);
  expect(document.onRouter?.map(({ salvoId }) => salvoId)).toEqual([b.id]);
  document = applySalvoEdits(document, [{ type: "delete-salvo", salvoId: b.id }]);
  expect(document.onRouter).toEqual([]);
  // A field a later Hubble adds stays as it was.
  expect((document as Record<string, unknown>).future).toEqual({ kept: 1 });
});

it("the fingerprint changes with the routes and not with the name or the row order", () => {
  const a = salvo();
  expect(salvoRoutesKey({ ...a, name: "Other" })).toBe(salvoRoutesKey(a));
  expect(salvoRoutesKey({ ...a, rows: [...a.rows].reverse() })).toBe(salvoRoutesKey(a));
  const changed = structuredClone(a);
  changed.rows[1]!.routes[0]!.source = 11;
  expect(salvoRoutesKey(changed)).not.toBe(salvoRoutesKey(a));
});

it("a page can't mark a salvo as stored on the router: only the router's answer does", () => {
  expect(
    PageSalvoEditsSchema.safeParse([
      { type: "keep-on-router", salvoId: randomUUID(), routerSalvo: 1, routes: "00000000" },
    ]).success,
  ).toBe(false);
  expect(PageSalvoEditsSchema.safeParse([{ type: "forget-on-router", salvoId: randomUUID() }]).success).toBe(true);
});

it("the simulated Quartz's salvo memory answers the AN65 messages as the note documents them", () => {
  const memory = new QuartzSalvoMemory({ sources: 8, destinations: 8, levels: 2 });
  expect(memory.reply(".QR5")).toBe(".E"); // no such salvo yet
  expect(memory.reply(".QSV1,2")).toBe(".E"); // no current salvo
  expect(memory.reply(".QC33")).toBe(".QC0");
  for (const step of quartzSalvoStoreSteps(5, [{ destination: 1, level: 2, source: 3 }], 2))
    expect(memory.reply(step.command)).toBe(".A");
  expect(memory.contents(5)).toEqual([{ destination: 1, level: 2, source: 3 }]);
  expect(memory.reply(".QL5")).toBe(".QL5,1");
  expect(memory.reply(".QSV9,1")).toBe(".E"); // past the router's destinations
  expect(memory.reply(".QD5")).toBe(".A");
  expect(memory.contents(5)).toEqual([]);
});

async function savedSalvo(router: Awaited<ReturnType<typeof startRouter>>, destination = 3) {
  const salvoId = randomUUID();
  await router.call("edit-salvos", [
    { type: "add-salvo", salvoId, name: "Show open" },
    {
      type: "set-sources",
      salvoId,
      changes: [
        { target: { destination, newRowId: randomUUID() }, levels: [1, 2], source: 9 },
        { target: { destination: 4, newRowId: randomUUID() }, levels: [1], source: 10 },
      ],
    },
  ]);
  return salvoId;
}

it("Quartz: storing keeps the salvo as router salvo 10, routes nothing, and router salvo 10 then recalls it", async () => {
  const router = await startRouter("evertz-quartz");
  expect(await router.call("salvos")).toMatchObject({ router: { label: "Quartz salvos 1–32", keeps: true } });
  const salvoId = await savedSalvo(router);
  const before = structuredClone(router.store.value("router-salvos") as SalvoDocument);
  const state = (await router.call("store-salvo", { salvoId, routerSalvo: 10 })) as { value: SalvoDocument };
  expect(state.value.onRouter).toEqual([
    { salvoId, routerSalvo: 10, routes: salvoRoutesKey(before.salvos[0]!) },
  ]);
  // The salvo itself is as it was, and nothing was routed by storing it.
  expect(state.value.salvos).toEqual(before.salvos);
  expect(router.route(3, 1)).toBe(3);
  // The router's own salvo 10, by the Salvos tab's Recall and by a Router Salvo key.
  await router.call("recall-salvo", { routerSalvo: 10 });
  await vi.waitFor(() => {
    expect([router.route(3, 1), router.route(3, 2), router.route(4, 1), router.route(4, 2)]).toEqual([9, 9, 10, 4]);
  });
});

it("Quartz: a refused store says why, keeps the Hubble salvo, and notes nothing", async () => {
  const router = await startRouter("evertz-quartz");
  // Destination 41 is past this simulated Quartz's 40: the router refuses that message.
  const salvoId = await savedSalvo(router, 41);
  const before = structuredClone(router.store.value("router-salvos"));
  await expect(router.call("store-salvo", { salvoId, routerSalvo: 7 })).rejects.toThrow(
    "Show open wasn't stored as router salvo 7: Quartz refused .QSV41,9 while storing destination 41 level V. Router salvo 7 may now hold part of it.",
  );
  expect(router.store.value("router-salvos")).toEqual(before);
});

it("Quartz: a salvo with no routes, or a number past 32, is refused before anything is sent", async () => {
  const router = await startRouter("evertz-quartz");
  const salvoId = randomUUID();
  await router.call("edit-salvos", [{ type: "add-salvo", salvoId, name: "Empty" }]);
  await expect(router.call("store-salvo", { salvoId, routerSalvo: 1 })).rejects.toThrow(
    "Empty has no routes to store",
  );
  await expect(router.call("store-salvo", { salvoId, routerSalvo: 33 })).rejects.toThrow();
});

it.each(["aja-kumo", "blackmagic-videohub", "ross-ultrix-ogp"] as HarnessRouterType[])(
  "%s: no published protocol stores a salvo, so there is no Also on router",
  async (type) => {
    const router = await startRouter(type);
    const salvos = (await router.call("salvos")) as { router: { keeps?: true } | null };
    expect(salvos.router?.keeps).toBeUndefined();
    const salvoId = await savedSalvo(router).catch(() => null);
    await expect(
      router.call("store-salvo", { salvoId: salvoId ?? randomUUID(), routerSalvo: 1 }),
    ).rejects.toThrow("This router can't keep Hubble's salvos");
  },
);
