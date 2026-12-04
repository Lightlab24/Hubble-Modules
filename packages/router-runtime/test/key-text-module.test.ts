import { expect, it, vi } from "vitest";
import type { ModuleFeedback } from "@hubble/module-sdk";
import { routerViewPreferences } from "../src/module.js";
import { startRoss } from "./ross-module-harness.js";

/*
 * What a key shows when its Button Text is `=` its SRC / DST cell: the router's name, live,
 * and for a destination switch the destination it is on. The real Ross module on its
 * Simulated router.
 */

const last = (feedback: readonly ModuleFeedback[], key: string) =>
  [...feedback].reverse().find((item) => (item as { key?: string }).key === key);

async function watch(
  ross: Awaited<ReturnType<typeof startRoss>>,
  rows: Record<string, Record<string, unknown>>,
) {
  await ross.instance.subscribeFeedback!(
    Object.entries(rows).map(
      ([key, values]) =>
        ({ id: "matrix", key, fields: ross.matrixFields(values) }) as never,
    ),
    { signal: new AbortController().signal },
  );
}
const text = (ross: Awaited<ReturnType<typeof startRoss>>, key: string) =>
  last(ross.feedback, key)?.appearance?.cells?.actionValue?.text;

it("says the router's name for a source and a destination, and follows a rename", async () => {
  const ross = await startRoss();
  await watch(ross, {
    source: { actionType: "select-source", actionGroup: ross.groupId, actionValue: 3 },
    destination: { actionType: "select-destination", actionGroup: ross.groupId, actionValue: "6" },
  });
  await vi.waitFor(() => {
    expect(text(ross, "source")).toBe("Source 3");
    expect(text(ross, "destination")).toBe("Destination 6");
  });
  // The cell itself still shows the number with the name.
  expect(last(ross.feedback, "destination")?.appearance?.cells?.actionValue?.label).toBe(
    "6 — Destination 6",
  );
  await ross.call("rename-names", [
    { kind: "destination", address: 6, expectedName: "Destination 6", name: "DIT 1" },
  ]);
  await vi.waitFor(() => expect(text(ross, "destination")).toBe("DIT 1"), { timeout: 3000 });
});

it("a switch says the destination it is on, and its first until it is on one", async () => {
  const ross = await startRoss();
  const row = { actionType: "select-destination", actionGroup: ross.groupId, actionValue: "6, 7, 9" };
  await watch(ross, { switch: row });
  await vi.waitFor(() => expect(text(ross, "switch")).toBe("Destination 6"));
  expect(last(ross.feedback, "switch")?.appearance?.cells?.actionValue?.label).toBe(
    "6 — Destination 6, 7 — Destination 7, 9 — Destination 9",
  );
  // A switch not yet on one of its destinations counts as on its first, so the first press
  // steps to the second; then each press steps on, and round again.
  for (const expected of ["Destination 7", "Destination 9", "Destination 6", "Destination 7"]) {
    expect(await ross.execute(row)).toMatchObject({ status: "success" });
    await vi.waitFor(() => expect(text(ross, "switch")).toBe(expected));
  }
});

it("puts the number first when asked, saves that with the page's preferences, and tells keys at once", async () => {
  const ross = await startRoss();
  await watch(ross, {
    destination: { actionType: "select-destination", actionGroup: ross.groupId, actionValue: "6" },
  });
  await vi.waitFor(() => expect(text(ross, "destination")).toBe("Destination 6"));
  expect(await ross.call("key-text")).toEqual({ numbers: false });
  expect(await ross.call("set-key-text", { numbers: true })).toEqual({ numbers: true });
  await vi.waitFor(() => expect(text(ross, "destination")).toBe("6 Destination 6"));
  expect(routerViewPreferences(ross.store.value("router-view"))).toMatchObject({
    zoom: 100,
    keyTextNumbers: true,
  });
  // Changed behind the module's back: an import, or Undo.
  ross.store.replace("router-view", { zoom: 100, keyTextNumbers: false });
  expect(await ross.call("key-text")).toEqual({ numbers: false });
  await vi.waitFor(() => expect(text(ross, "destination")).toBe("Destination 6"));
  await expect(ross.call("set-key-text", { numbers: "yes" })).rejects.toThrow();
});
