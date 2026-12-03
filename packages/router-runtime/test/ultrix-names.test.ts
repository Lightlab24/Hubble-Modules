import { expect, it, vi } from "vitest";
import { UltrixDatabaseClient } from "@hubble/protocol-ultrix-ogp";
import { fakeUltrix } from "../../protocol-ultrix-ogp/test/database-web.test.js";
import { ultrixNamesService } from "../src/ultrix-names.js";

/*
 * Names on a real Ultrix: the lists are read once, kept right from the router's change
 * notices, and a rename reads only the rows it changes. The router here is a stand-in.
 */

async function open() {
  const router = await fakeUltrix();
  const sockets: {
    onopen?: (() => void) | null;
    onmessage: ((event: { data: unknown }) => void) | null;
    onclose: (() => void) | null;
    onerror: (() => void) | null;
    close(): void;
  }[] = [];
  const client = new UltrixDatabaseClient({
    host: "127.0.0.1",
    port: router.port,
    reconnectDelayMs: 5,
    createWebSocket: () => {
      const socket = { onopen: null, onmessage: null, onclose: null, onerror: null, close() {} };
      sockets.push(socket);
      return socket;
    },
  });
  const service = ultrixNamesService(client);
  const notices = vi.fn();
  service.subscribe(notices);
  sockets[0]!.onopen!();
  const lists = (requests: readonly string[]) =>
    requests.filter((request) => request.endsWith("/agdata")).length;
  return { router, service, sockets, notices, lists };
}

it("reads the lists once, numbered as Hubble counts, and then answers from what it holds", async () => {
  const { router, service, lists } = await open();
  const first = await service.read();
  expect(first.blocked).toBeNull();
  expect(first.sources).toEqual([
    { address: 1, name: "CAM 1", description: "HDR 1-1" },
    { address: 2, name: "CAM 2", description: "HDR 1-2" },
  ]);
  expect(first.destinations.map(({ address, name }) => [address, name])).toEqual([
    [5, "LD 22"],
    [6, "Adam Dit 1"],
  ]);
  await service.read();
  expect(lists(router.requests)).toBe(2);
  service.close();
});

it("renames by reading only the rows it changes", async () => {
  const { router, service, lists } = await open();
  await service.read();
  router.requests.length = 0;
  await service.rename([
    { kind: "destination", address: 6, expectedName: "Adam Dit 1", name: "DIT 1" },
    { kind: "source", address: 2, expectedName: "CAM 2", description: "Centre wide" },
  ]);
  expect(lists(router.requests)).toBe(0);
  expect(router.posts.map(({ path, body }) => [path, body])).toEqual([
    ["/source/update", [{ description: "Centre wide", id: 2, name: "CAM 2", parentId: 0, tags: "", tally: "", uiId: 1 }]],
    ["/destination/update", [{ description: "DST 6", id: 6, name: "DIT 1", tags: "dit", tally: "", tallyMode: 2, uiId: 5 }]],
  ]);
  expect((await service.read()).destinations[1]).toEqual({ address: 6, name: "DIT 1", description: "DST 6" });
  expect(lists(router.requests)).toBe(0);
  service.close();
});

it("sends nothing when one row was renamed elsewhere, even if this service hadn't heard", async () => {
  const { router, service } = await open();
  await service.read();
  // DashBoard renames it and the notice is lost.
  router.tables.destination[1]!.name = "PRESS";
  await expect(
    service.rename([
      { kind: "source", address: 1, expectedName: "CAM 1", name: "A" },
      { kind: "destination", address: 6, expectedName: "Adam Dit 1", name: "B" },
    ]),
  ).rejects.toThrow("Destination 6 is now called PRESS on the router");
  await expect(
    service.rename([{ kind: "source", address: 9, expectedName: "X", name: "Y" }]),
  ).rejects.toThrow("The router no longer has Source 9");
  expect(router.posts).toEqual([]);
  service.close();
});

it("follows a rename made elsewhere from the notice, one row at a time", async () => {
  const { router, service, sockets, notices, lists } = await open();
  await service.read();
  router.requests.length = 0;
  router.tables.source[0]!.name = "CAM 1 LONG";
  sockets[0]!.onmessage!({
    data: JSON.stringify({ dbName: "SHOW", table: "sources", rowIds: [1], operation: 2 }),
  });
  await vi.waitFor(() => expect(notices).toHaveBeenCalledTimes(1));
  expect((await service.read()).sources[0]!.name).toBe("CAM 1 LONG");
  expect(lists(router.requests)).toBe(0);
  service.close();
});

it("reads the lists again after rows were added or the notice channel dropped", async () => {
  const { router, service, sockets, notices, lists } = await open();
  await service.read();
  router.requests.length = 0;
  router.tables.source.push({ description: "", id: 3, name: "CAM 3", parentId: 0, tags: "", tally: "", uiId: 2 });
  sockets[0]!.onmessage!({
    data: JSON.stringify({ dbName: "SHOW", table: "sources", rowIds: [3], operation: 1 }),
  });
  expect(notices).toHaveBeenCalledTimes(1);
  expect((await service.read()).sources).toHaveLength(3);
  expect(lists(router.requests)).toBe(2);

  router.requests.length = 0;
  sockets[0]!.onclose!();
  router.tables.source[2]!.name = "CAM 3 B";
  await vi.waitFor(() => expect(sockets).toHaveLength(2));
  sockets[1]!.onopen!();
  expect((await service.read()).sources[2]!.name).toBe("CAM 3 B");
  expect(lists(router.requests)).toBe(2);
  service.close();
});
