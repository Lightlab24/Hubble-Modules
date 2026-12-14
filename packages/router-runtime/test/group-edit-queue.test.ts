import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { GroupEditQueue } from "../src/frontend/group-edit-queue.js";
import type { GroupPage } from "../src/group-page.js";
const deferred = <T>() => {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};
const page = (): GroupPage => {
  const contextId = randomUUID();
  return {
    contexts: [{ contextId, name: "Operator" }],
    contextId,
    automaticTake: false,
    groups: [],
  };
};

it("creates full stable groups immediately and keeps a second edit through the first unresolved receipt", async () => {
  const initial = page(),
    first = deferred<GroupPage>(),
    second = deferred<GroupPage>(),
    changed = vi.fn();
  const save = vi
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  const queue = new GroupEditQueue(initial, save, changed, vi.fn()),
    id = randomUUID(),
    contextId = initial.contextId!;
  const add = queue.edit({ operation: "add", contextId, id, name: "Studio" });
  const rename = queue.edit({
    operation: "rename",
    contextId,
    id,
    name: "Truck",
  });
  expect(queue.snapshot.groups).toEqual([
    { id, name: "Truck", automaticTake: false },
  ]);
  expect(save).toHaveBeenCalledTimes(1);
  first.resolve({
    ...initial,
    groups: [{ id, name: "Studio", automaticTake: false }],
  });
  await add;
  expect(queue.snapshot.groups).toEqual([
    { id, name: "Truck", automaticTake: false },
  ]);
  second.resolve({
    ...initial,
    groups: [{ id, name: "Truck", automaticTake: false }],
  });
  await rename;
  expect(queue.snapshot.groups).toEqual([
    { id, name: "Truck", automaticTake: false },
  ]);
  expect(queue.busy).toBe(false);
});

it("rolls back a failed addition and its dependent rename, preserves unrelated work, and ignores a stale read", async () => {
  const initial = page(),
    first = deferred<GroupPage>(),
    changed = vi.fn(),
    failed = vi.fn();
  const save = vi
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce({ ...initial, automaticTake: true });
  const queue = new GroupEditQueue(initial, save, changed, failed),
    epoch = queue.readEpoch,
    id = randomUUID(),
    contextId = initial.contextId!;
  const add = queue
    .edit({ operation: "add", contextId, id, name: "Studio" })
    .catch((error) => error);
  const rename = queue
    .edit({ operation: "rename", contextId, id, name: "Truck" })
    .catch((error) => error);
  const toggle = queue.edit({
    operation: "automatic-take",
    contextId,
    enabled: true,
  });
  expect(queue.snapshot).toMatchObject({
    automaticTake: true,
    groups: [{ id, name: "Truck", automaticTake: false }],
  });
  first.reject(new Error("Save failed"));
  expect(await add).toBeInstanceOf(Error);
  expect(await rename).toBeInstanceOf(Error);
  await toggle;
  queue.refresh(initial, epoch);
  expect(queue.snapshot).toMatchObject({ automaticTake: true, groups: [] });
  expect(save).toHaveBeenCalledTimes(2);
  expect(failed).toHaveBeenCalledWith(
    "Save failed",
    expect.objectContaining({ operation: "add" }),
  );
});

it("removes a row immediately and restores it on rejection while keeping another group edit", async () => {
  const initial = page(),
    first = deferred<GroupPage>(),
    a = randomUUID(),
    b = randomUUID();
  initial.groups = [
    { id: a, name: "A", automaticTake: false },
    { id: b, name: "B", automaticTake: false },
  ];
  const save = vi
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce({
      ...initial,
      groups: [
        { id: a, name: "A", automaticTake: false },
        { id: b, name: "Truck", automaticTake: false },
      ],
    });
  const queue = new GroupEditQueue(initial, save, vi.fn(), vi.fn()),
    contextId = initial.contextId!;
  const remove = queue
    .edit({ operation: "delete", contextId, id: a })
    .catch((error) => error);
  const rename = queue.edit({
    operation: "rename",
    contextId,
    id: b,
    name: "Truck",
  });
  expect(queue.snapshot.groups).toEqual([
    { id: b, name: "Truck", automaticTake: false },
  ]);
  first.reject(new Error("Storage failed"));
  await remove;
  await rename;
  expect(queue.snapshot.groups).toEqual([
    { id: a, name: "A", automaticTake: false },
    { id: b, name: "Truck", automaticTake: false },
  ]);
});

it("puts a deleted group back where it was, at once, for Undo", async () => {
  const [a, b, c] = [randomUUID(), randomUUID(), randomUUID()];
  const initial = {
      ...page(),
      groups: [
        { id: a, name: "A", automaticTake: false },
        { id: b, name: "B", automaticTake: false },
        { id: c, name: "C", automaticTake: false },
      ],
    },
    removed = deferred<GroupPage>(),
    restored = deferred<GroupPage>();
  const save = vi
    .fn()
    .mockReturnValueOnce(removed.promise)
    .mockReturnValueOnce(restored.promise);
  const queue = new GroupEditQueue(initial, save, vi.fn(), vi.fn()),
    contextId = initial.contextId!;
  const remove = queue.edit({ operation: "delete", contextId, id: b });
  expect(queue.snapshot.groups.map(({ name }) => name)).toEqual(["A", "C"]);
  // Undo before the delete has been saved: the group is back in the middle straight away.
  const undo = queue.edit({
    operation: "add",
    contextId,
    id: b,
    name: "B",
    index: 1,
  });
  expect(queue.snapshot.groups.map(({ name }) => name)).toEqual([
    "A",
    "B",
    "C",
  ]);
  removed.resolve({
    ...initial,
    groups: [initial.groups[0]!, initial.groups[2]!],
  });
  await remove;
  expect(save).toHaveBeenLastCalledWith({
    operation: "add",
    contextId,
    id: b,
    name: "B",
    index: 1,
  });
  restored.resolve(initial);
  await undo;
  expect(queue.snapshot.groups.map(({ id }) => id)).toEqual([a, b, c]);
});

it("shows each group's Automatic Take at once, keeps a second group's while the first save is held, and puts back a refused one alone", async () => {
  const initial = page();
  const a = randomUUID(),
    b = randomUUID();
  initial.groups = [
    { id: a, name: "A", automaticTake: false },
    { id: b, name: "B", automaticTake: false },
  ];
  const first = deferred<GroupPage>(),
    second = deferred<GroupPage>();
  const save = vi
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  const changed = vi.fn(),
    failed = vi.fn();
  const queue = new GroupEditQueue(initial, save, changed, failed),
    contextId = initial.contextId!;
  const turnA = queue
    .edit({
      operation: "group-automatic-take",
      contextId,
      id: a,
      enabled: true,
    })
    .catch((error) => error);
  expect(queue.snapshot.groups.map((group) => group.automaticTake)).toEqual([
    true,
    false,
  ]);
  const turnB = queue.edit({
    operation: "group-automatic-take",
    contextId,
    id: b,
    enabled: true,
  });
  expect(queue.snapshot.groups.map((group) => group.automaticTake)).toEqual([
    true,
    true,
  ]);
  first.reject(new Error("The workspace refused this save."));
  expect(await turnA).toBeInstanceOf(Error);
  expect(failed).toHaveBeenCalledWith(
    "The workspace refused this save.",
    expect.objectContaining({ operation: "group-automatic-take" }),
  );
  expect(queue.snapshot.groups.map((group) => group.automaticTake)).toEqual([
    false,
    true,
  ]);
  second.resolve({
    ...initial,
    groups: [
      { id: a, name: "A", automaticTake: false },
      { id: b, name: "B", automaticTake: true },
    ],
  });
  await turnB;
  expect(queue.snapshot.groups.map((group) => group.automaticTake)).toEqual([
    false,
    true,
  ]);
});
