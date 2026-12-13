import { expect, it, vi } from "vitest";
import { createRouterPageApi } from "../src/frontend/page-client.js";
import {
  NamesModel,
  nameChanges,
  stageNameEdits,
  stagedKey,
} from "../src/frontend/names-client.js";
import type { RouterNameLists } from "../src/router-names.js";
import { cleanups, startRoss } from "./ross-module-harness.js";

/*
 * Renaming sources and destinations on the router from the Router page's Names tab, with the
 * real Ross module on its Simulated router. Nothing reaches a real router.
 */

type Ross = Awaited<ReturnType<typeof startRoss>>;

function openNames(ross: Ross, hold?: { release: () => void; wait: Promise<void> }) {
  const failures: string[] = [];
  const bridge = {
    call: async (commandId: string, value?: unknown) => {
      if (commandId === "rename-names" && hold) await hold.wait;
      return ross.call(commandId, value ?? null);
    },
  };
  const page = new NamesModel(bridge as never, (message) => failures.push(message));
  return { bridge, failures, page };
}

/** The names Patch, the Spreadsheet and keys show: the module's own route lists. */
const labels = (ross: Ross, resource: "sources" | "destinations") => {
  const query = { afterAddress: null, limit: 4, search: null };
  const page =
    resource === "sources"
      ? ross.manager.queryRouteSources(ross.connectionId, query as never)
      : ross.manager.queryRouteDestinations(ross.connectionId, {
          ...query,
          source: null,
          levels: [],
        } as never);
  return page.entries.map(({ label }) => label);
};

it("lists the router's names and says the Names tab is there", async () => {
  const ross = await startRoss();
  expect(await ross.call("settings")).toMatchObject({ names: true, tab: "routes" });
  const { page, failures } = openNames(ross);
  await page.load();
  const view = page.view();
  expect(view.loaded).toBe(true);
  expect(view.blocked).toBeNull();
  expect(view.sources).toHaveLength(40);
  expect(view.destinations).toHaveLength(40);
  expect(view.sources[2]).toEqual({ address: 3, name: "Source 3", description: "" });
  expect(failures).toEqual([]);
  await ross.call("set-tab", "names");
  expect(await ross.call("settings")).toMatchObject({ tab: "names" });
});

it("holds typed names until Rename, then the router and every Hubble list have them", async () => {
  const ross = await startRoss();
  const { page, failures } = openNames(ross);
  await page.load();

  page.stage([
    { kind: "source", address: 3, field: "name", value: "CAM 3 WIDE" },
    { kind: "source", address: 3, field: "description", value: "Stage right" },
    { kind: "destination", address: 2, field: "name", value: "REC B" },
  ]);
  // Shown at once, and nothing sent.
  expect(page.view().changedCount).toBe(2);
  expect(page.view().staged.get(stagedKey("source", 3, "name"))).toBe("CAM 3 WIDE");
  expect(labels(ross, "sources")).toEqual(["Source 1", "Source 2", "Source 3", "Source 4"]);
  // Typing the router's own value back is no change.
  page.stage([{ kind: "destination", address: 2, field: "name", value: "Destination 2" }]);
  expect(page.view().changedCount).toBe(1);
  page.stage([{ kind: "destination", address: 2, field: "name", value: "REC B" }]);

  await page.send();
  expect(failures).toEqual([]);
  expect(page.view().changedCount).toBe(0);
  expect(page.view().sources[2]).toEqual({
    address: 3,
    name: "CAM 3 WIDE",
    description: "Stage right",
  });
  // Patch, the Spreadsheet and keys read these lists; they follow a moment later.
  await vi.waitFor(
    () => {
      expect(labels(ross, "sources")).toEqual(["Source 1", "Source 2", "CAM 3 WIDE", "Source 4"]);
      expect(labels(ross, "destinations")).toEqual([
        "Destination 1",
        "REC B",
        "Destination 3",
        "Destination 4",
      ]);
    },
    { timeout: 3000 },
  );
});

it("keeps reading names over OGP until a router that is slow to show a rename shows it", async () => {
  const ross = await startRoss();
  const refresh = ross.manager.refreshNames.bind(ross.manager);
  // A real Ultrix answers the rename before its OGP lists have the new name.
  let stale = 2;
  const spy = vi
    .spyOn(ross.manager, "refreshNames")
    .mockImplementation((id) => (stale-- > 0 ? Promise.resolve() : refresh(id)));
  const { page } = openNames(ross);
  await page.load();
  page.stage([{ kind: "source", address: 2, field: "name", value: "CAM 2" }]);
  await page.send();
  expect(labels(ross, "sources")[1]).toBe("Source 2");
  await vi.waitFor(() => expect(labels(ross, "sources")[1]).toBe("CAM 2"), {
    timeout: 5000,
  });
  // It stops once the name shows.
  const calls = spy.mock.calls.length;
  expect(calls).toBe(3);
  await new Promise((resolve) => setTimeout(resolve, 2300));
  expect(spy.mock.calls.length).toBe(calls);
});

it("keeps a second edit made while the first rename is still on its way", async () => {
  const ross = await startRoss();
  let release = () => {};
  const hold = { wait: new Promise<void>((resolve) => (release = resolve)), release };
  const { page, failures } = openNames(ross, hold);
  await page.load();
  page.stage([{ kind: "source", address: 1, field: "name", value: "CAM 1" }]);
  const sending = page.send();
  expect(page.view().sending).toBe(true);
  // Still typing while the router answers.
  page.stage([{ kind: "source", address: 2, field: "name", value: "CAM 2" }]);
  expect(page.view().changedCount).toBe(2);
  release();
  await sending;
  await vi.waitFor(() => expect(page.view().sources[0]!.name).toBe("CAM 1"));
  expect(page.view().sending).toBe(false);
  expect(page.view().changedCount).toBe(1);
  expect(page.view().staged.get(stagedKey("source", 2, "name"))).toBe("CAM 2");
  await vi.waitFor(() =>
    expect(labels(ross, "sources").slice(0, 2)).toEqual(["CAM 1", "Source 2"]),
  );
  expect(failures).toEqual([]);
});

it("refuses the whole request when a name changed on the router meanwhile, and keeps what was typed", async () => {
  const ross = await startRoss();
  const first = openNames(ross);
  const second = openNames(ross);
  await first.page.load();
  await second.page.load();
  second.page.stage([{ kind: "source", address: 5, field: "name", value: "JIB" }]);
  await second.page.send();

  // This page still shows Source 5 under its old name.
  first.page.stage([
    { kind: "source", address: 4, field: "name", value: "CAM 4" },
    { kind: "source", address: 5, field: "name", value: "CRANE" },
  ]);
  await first.page.send();
  // No toast: the last line and each cell say the router's reason, and keep what was typed.
  expect(first.failures).toEqual([]);
  expect(first.page.view().sendFailure).toEqual({
    reason: "Source 5 is now called JIB on the router",
    keys: new Set([stagedKey("source", 4, "name"), stagedKey("source", 5, "name")]),
  });
  // Neither rename went, and both typed values are still there to send again.
  await vi.waitFor(() => expect(first.page.view().sources[4]!.name).toBe("JIB"));
  expect(first.page.view().sources[3]!.name).toBe("Source 4");
  expect(first.page.view().changedCount).toBe(2);
  // Typing one again takes its failure away; the other still shows it.
  first.page.stage([{ kind: "source", address: 4, field: "name", value: "CAM 4" }]);
  expect([...first.page.view().sendFailure!.keys]).toEqual([stagedKey("source", 5, "name")]);
  await first.page.send();
  expect(first.page.view().sendFailure).toBeNull();
  expect(first.page.view().sources[4]!.name).toBe("CRANE");
  expect(first.page.view().changedCount).toBe(0);
});

it("every open page follows a rename made in another window", async () => {
  const ross = await startRoss();
  const watcher = openNames(ross);
  const api = createRouterPageApi(watcher.bridge as never, (_c, _g, _s, names) => {
    watcher.page.follow(names);
  });
  await api.connectRouterState(ross.connectionId, () => {});
  cleanups.push(() => api.disconnectRouterState());
  await watcher.page.load();

  const editor = openNames(ross);
  await editor.page.load();
  editor.page.stage([{ kind: "destination", address: 7, field: "name", value: "TX MAIN" }]);
  await editor.page.send();
  await vi.waitFor(() =>
    expect(watcher.page.view().destinations[6]!.name).toBe("TX MAIN"),
  );
});

it("refuses an empty name and a rename the module wasn't asked for properly", async () => {
  const ross = await startRoss();
  const { page, failures } = openNames(ross);
  await page.load();
  page.stage([{ kind: "source", address: 1, field: "name", value: "   " }]);
  // The cell keeps what was typed and says why; nothing is counted or sent, and no toast.
  expect(failures).toEqual([]);
  expect(page.view().refused.get(stagedKey("source", 1, "name"))).toEqual({
    value: "   ",
    reason: "A name can't be empty",
  });
  expect(page.view().changedCount).toBe(0);
  page.stage([{ kind: "source", address: 1, field: "name", value: "CAM 1" }]);
  expect(page.view().refused.size).toBe(0);
  page.clear();
  // A description may be cleared.
  await ross.call("rename-names", [
    { kind: "source", address: 1, expectedName: "Source 1", description: "Long lens" },
  ]);
  await page.load();
  page.stage([{ kind: "source", address: 1, field: "description", value: "" }]);
  expect(page.view().changedCount).toBe(1);
  await expect(
    ross.call("rename-names", [{ kind: "source", address: 1, expectedName: "Source 1" }]),
  ).rejects.toThrow();
  await expect(
    ross.call("rename-names", [
      { kind: "source", address: 1, expectedName: "Source 1", name: "two\nlines" },
    ]),
  ).rejects.toThrow();
});

it("builds one change per row from what was typed", () => {
  const lists: RouterNameLists = {
    sources: [
      { address: 1, name: "A", description: "" },
      { address: 2, name: "B", description: "old" },
    ],
    destinations: [{ address: 1, name: "X", description: "" }],
    blocked: null,
  };
  const { staged, refused } = stageNameEdits(lists, new Map(), [
    { kind: "source", address: 2, field: "name", value: "B2" },
    { kind: "source", address: 2, field: "description", value: "new" },
    { kind: "destination", address: 1, field: "name", value: "X" },
    { kind: "source", address: 9, field: "name", value: "gone" },
  ]);
  expect(refused.size).toBe(0);
  expect(nameChanges(lists, staged)).toEqual([
    { kind: "source", address: 2, expectedName: "B", name: "B2", description: "new" },
  ]);
});

it("Refresh router names reads the Names lists again and tells every open page", async () => {
  const ross = await startRoss();
  const read = vi.spyOn(ross.manager.names(ross.connectionId)!, "read");
  const watcher = openNames(ross);
  let told: number | undefined;
  const api = createRouterPageApi(watcher.bridge as never, (_c, _g, _s, names) => {
    told = names;
  });
  await api.connectRouterState(ross.connectionId, () => {});
  cleanups.push(() => api.disconnectRouterState());
  const before = told;
  await ross.call("refresh");
  expect(read).toHaveBeenCalledWith(undefined, { refresh: true });
  await vi.waitFor(() => expect(told).not.toBe(before));
});
