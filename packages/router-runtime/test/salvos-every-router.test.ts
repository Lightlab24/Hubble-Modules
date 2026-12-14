import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { moduleFieldDefault, type ModuleContext, type ModuleHostServices } from "@hubble/module-sdk";
import kumo from "../../../modules/aja-kumo/src/module.js";
import videohub from "../../../modules/blackmagic-videohub/src/module.js";
import quartz from "../../../modules/evertz-quartz/src/module.js";
import { routerSettings } from "../src/manifest.js";
import type { SalvoDocument } from "../src/salvos.js";
import { SalvoModel } from "../src/frontend/salvo-client.js";
import { cleanups, documentStore } from "./ross-module-harness.js";

/*
 * KUMO, Videohub and Quartz keep the same Hubble salvos as Ultrix, saved in the workspace and
 * recalled as routes, each on its module's own simulator. Nothing reaches a real router.
 */

const ROUTERS = [
  ["aja-kumo", kumo, 8],
  ["blackmagic-videohub", videohub, 0],
  ["evertz-quartz", quartz, 32],
] as const;

async function start(type: (typeof ROUTERS)[number][0], module: (typeof ROUTERS)[number][1]) {
  const scope = { kind: "connection" as const, workspaceId: randomUUID(), connectionId: randomUUID() };
  const store = documentStore({ "routing-groups": { contexts: [] }, "router-view": {}, "router-salvos": { salvos: [] } });
  const services = {
    request: async (service: string, _version: number, raw: unknown, signal?: AbortSignal) => {
      if (service === "contexts")
        return (raw as { method: string }).method === "watch"
          ? new Promise((_resolve, reject) => signal?.addEventListener("abort", () => reject(new Error("Cancelled"))))
          : { revision: "a".repeat(64), contexts: [] };
      return store.request(raw as never, signal);
    },
  } as unknown as ModuleHostServices;
  const runtimeDirectory = await mkdtemp(path.join(tmpdir(), "router-salvos-"));
  cleanups.push(() => rm(runtimeDirectory, { recursive: true, force: true }));
  let latest: unknown;
  const context: ModuleContext = {
    connectionEnabled: true,
    runtimeDirectory,
    scope,
    instanceId: randomUUID(),
    settings: {
      ...Object.fromEntries(routerSettings(type).map((field) => [field.id, moduleFieldDefault(field)])),
      simulated: true,
      sourceLimit: 40,
      destinationLimit: 40,
    } as never,
    services,
    modules: { publish: vi.fn(async (_id: string, _version: number, value: unknown) => value) } as never,
    log: vi.fn(),
    publishFeedback: vi.fn(),
    publishState: (state) => {
      latest = state;
    },
    publishEvent: vi.fn(),
  };
  const instance = module.createInstance(context);
  cleanups.push(() => instance.dispose());
  await instance.start();
  await vi.waitFor(() => expect(latest).toMatchObject({ phase: "ready" }), { timeout: 5000 });
  const call = (commandId: string, value: unknown = null) =>
    instance.call!("page.routing", { sectionId: "router", commandId, value } as never, {
      signal: new AbortController().signal,
      log: vi.fn(),
    });
  return { call, store };
}

it.each(ROUTERS)("%s keeps Hubble salvos in the workspace, recalls them as routes, and lists its own", async (type, module, own) => {
  const { call, store } = await start(type, module);
  expect(await call("settings")).toMatchObject({ salvos: true });
  const salvoId = randomUUID();
  const saved = (await call("edit-salvos", [
    { type: "add-salvo", salvoId, name: "Show open" },
    {
      type: "set-sources",
      salvoId,
      changes: [{ target: { destination: 2, newRowId: randomUUID() }, levels: [1], source: 5 }],
    },
  ])) as { value: SalvoDocument };
  // Saved where workspace export and import carry module documents, and nothing routed.
  expect(store.value("router-salvos")).toEqual(saved.value);
  const read = (await call("salvos")) as { router: { salvos: unknown[] } | null };
  expect(read.router?.salvos.length ?? 0).toBe(own);
  expect(await call("recall-salvo", { salvoId })).toEqual({ failed: [], skipped: [], message: null });
  if (own > 0)
    expect(await call("recall-salvo", { routerSalvo: own })).toEqual({ failed: [], skipped: [], message: null });
  else await expect(call("recall-salvo", { routerSalvo: 1 })).rejects.toThrow("That salvo isn't on this router");
});

it("the page's Recall waits for edits on their way, and a refused Recall is the page's to show, not a toast", async () => {
  const { call } = await start("aja-kumo", kumo);
  const bridge = { call: vi.fn((commandId: string, value?: unknown) => call(commandId, value)) };
  const failures: string[] = [];
  const page = new SalvoModel(bridge as never, (message) => failures.push(message));
  await page.load();
  expect(page.view().router?.label).toBe("AJA salvos 1–8");
  const salvoId = randomUUID();
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  bridge.call.mockImplementationOnce(async (commandId: string, value?: unknown) => {
    await held;
    return call(commandId, value);
  });
  page.edit([
    { type: "add-salvo", salvoId, name: "Show open" },
    {
      type: "set-sources",
      salvoId,
      changes: [{ target: { destination: 2, newRowId: randomUUID() }, levels: [1], source: 5 }],
    },
  ]);
  const recalled = page.recall({ salvoId });
  await new Promise((resolve) => setTimeout(resolve, 50));
  // Recall has not gone: the salvo is not saved yet.
  expect(bridge.call.mock.calls.map(([commandId]) => commandId)).not.toContain("recall-salvo");
  release();
  await expect(recalled).resolves.toEqual({ kind: "report", failed: [], skipped: [], message: null });
  bridge.call.mockImplementationOnce(async () => {
    throw new Error("Error: Module is restarting");
  });
  await expect(page.recall({ salvoId })).resolves.toEqual({ kind: "error", reason: "Module is restarting" });
  expect(failures).toEqual([]);
});

it("a refused save takes back its edit and the edits made on top of it, with one message", async () => {
  const { call } = await start("blackmagic-videohub", videohub);
  const bridge = { call: vi.fn((commandId: string, value?: unknown) => call(commandId, value)) };
  const failures: string[] = [];
  const page = new SalvoModel(bridge as never, (message) => failures.push(message));
  await page.load();
  let refuse = () => {};
  const held = new Promise<void>((resolve) => (refuse = resolve));
  bridge.call.mockImplementationOnce(async () => {
    await held;
    throw new Error("The workspace refused this save.");
  });
  const salvoId = randomUUID();
  page.edit([{ type: "add-salvo", salvoId, name: "Refused" }]);
  page.edit([{ type: "rename-salvo", salvoId, name: "Renamed" }]);
  const keptId = randomUUID();
  page.edit([{ type: "add-salvo", salvoId: keptId, name: "Kept" }]);
  // Shown at once, before any save answers.
  expect(page.view().document.salvos.map(({ name }) => name)).toEqual(["Renamed", "Kept"]);
  refuse();
  await vi.waitFor(() => expect(page.view().saving).toBe(false));
  await vi.waitFor(() => expect(page.view().document.salvos.map(({ name }) => name)).toEqual(["Kept"]));
  expect(failures).toEqual(["Salvo change wasn't saved: The workspace refused this save."]);
});
