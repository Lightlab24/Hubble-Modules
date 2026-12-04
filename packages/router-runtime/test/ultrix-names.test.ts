import { expect, it } from "vitest";
import { UltrixDatabaseClient } from "@hubble/protocol-ultrix-ogp";
import { fakeUltrix } from "../../protocol-ultrix-ogp/test/database-web.test.js";
import { ultrixNamesService } from "../src/ultrix-names.js";

/*
 * Names on a real Ultrix: the lists are read once and held, read again only when asked, and
 * a rename reads only the rows it changes. The router here is a stand-in.
 */

async function open(options: { dbMode?: number } = {}) {
  const router = await fakeUltrix(options);
  const service = ultrixNamesService(
    new UltrixDatabaseClient({ host: "127.0.0.1", port: router.port }),
  );
  const lists = () =>
    router.requests.filter((request) => request.endsWith("/agdata")).length;
  return { router, service, lists };
}

it("reads the lists once, numbered as Hubble counts, and then answers from what it holds", async () => {
  const { service, lists } = await open();
  // The background read at start and the first open of Names share one read.
  service.prepare!();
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
  expect(lists()).toBe(2);
});

it("shows a rename made elsewhere only after a refresh", async () => {
  const { router, service, lists } = await open();
  await service.read();
  router.tables.source[0]!.name = "CAM 1 LONG";
  expect((await service.read()).sources[0]!.name).toBe("CAM 1");
  expect((await service.read(undefined, { refresh: true })).sources[0]!.name).toBe("CAM 1 LONG");
  expect(lists()).toBe(4);
});

it("renames by reading only the rows it changes", async () => {
  const { router, service, lists } = await open();
  await service.read();
  router.requests.length = 0;
  await service.rename([
    { kind: "destination", address: 6, expectedName: "Adam Dit 1", name: "DIT 1" },
    { kind: "source", address: 2, expectedName: "CAM 2", description: "Centre wide" },
  ]);
  expect(lists()).toBe(0);
  expect(router.posts.map(({ path, body }) => [path, body])).toEqual([
    ["/source/update", [{ description: "Centre wide", id: 2, name: "CAM 2", parentId: 0, tags: "", tally: "", uiId: 1 }]],
    ["/destination/update", [{ description: "DST 6", id: 6, name: "DIT 1", tags: "dit", tally: "", tallyMode: 2, uiId: 5 }]],
  ]);
  expect((await service.read()).destinations[1]).toEqual({ address: 6, name: "DIT 1", description: "DST 6" });
  expect(lists()).toBe(0);
});

it("sends nothing when one row was renamed elsewhere, and then shows that row's new name", async () => {
  const { router, service } = await open();
  await service.read();
  // DashBoard renames it; Hubble hasn't refreshed.
  router.tables.destination[1]!.name = "PRESS";
  await expect(
    service.rename([
      { kind: "source", address: 1, expectedName: "CAM 1", name: "A" },
      { kind: "destination", address: 6, expectedName: "Adam Dit 1", name: "B" },
    ]),
  ).rejects.toThrow("Destination 6 is now called PRESS on the router");
  await expect(
    service.rename([{ kind: "source", address: 9, expectedName: "X", name: "Y" }]),
  ).rejects.toThrow("The router has no Source 9 in the names Hubble holds; refresh router names");
  expect(router.posts).toEqual([]);
  expect((await service.read()).destinations[1]!.name).toBe("PRESS");
});

it("refuses to rename while the database is protected or mid-edit, and still lists the names", async () => {
  for (const [dbMode, words] of [
    [1, "protected"],
    [2, "not Auto Save"],
  ] as const) {
    const { router, service } = await open({ dbMode });
    expect((await service.read()).blocked).toContain(words);
    await expect(
      service.rename([{ kind: "source", address: 1, expectedName: "CAM 1", name: "A" }]),
    ).rejects.toThrow(words);
    expect(router.posts).toEqual([]);
  }
});
