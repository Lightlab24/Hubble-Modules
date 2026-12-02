import test from "node:test";
import assert from "node:assert/strict";
import { createModuleHarness } from "@hubble/module-sdk/testing";
import module from "../src/index.js";
import { MAX_DEVICES } from "../src/devices.js";

const page = (commandId: string, value: unknown = null) => ({
  commandId,
  value,
});

test("the page's commands change the list and publish it, one instance at a time", async () => {
  const first = createModuleHarness(module);
  const second = createModuleHarness(module);
  await first.instance.start();
  await second.instance.start();
  try {
    const call = (harness: typeof first, commandId: string, value?: unknown) =>
      harness.instance.call!(
        "page.devices",
        page(commandId, value),
        harness.execution(),
      );
    await call(first, "add");
    await call(first, "add");
    await call(first, "set-polling", false);
    assert.deepEqual(first.states.at(-1)?.values, {
      devices: [
        { id: "device-1", name: "Device 1", address: "10.0.0.1" },
        { id: "device-2", name: "Device 2", address: "10.0.0.2" },
      ],
      polling: false,
    });
    await call(first, "remove", "device-1");
    assert.deepEqual(
      (first.states.at(-1)?.values.devices as { id: string }[]).map(
        (device) => device.id,
      ),
      ["device-2"],
    );
    // A removed device's number is not handed out again.
    await call(first, "add");
    assert.equal(
      (first.states.at(-1)?.values.devices as { id: string }[]).at(-1)?.id,
      "device-3",
    );
    // The other instance saw none of it.
    assert.deepEqual(second.states.at(-1)?.values, {
      devices: [],
      polling: true,
    });
    assert.equal(first.controls.length, 0);
  } finally {
    await first.instance.dispose();
    await first.instance.dispose();
    await second.instance.dispose();
  }
});

test("a refused command changes nothing, so the page can put its edit back", async () => {
  const harness = createModuleHarness(module);
  await harness.instance.start();
  try {
    const call = (commandId: string, value?: unknown, signal?: AbortSignal) =>
      harness.instance.call!(
        "page.devices",
        page(commandId, value),
        harness.execution(signal),
      );
    for (let count = 0; count < MAX_DEVICES; count++) await call("add");
    const published = harness.states.length;
    assert.throws(() => call("add"), /holds at most 5 devices/u);
    assert.throws(() => call("remove", "device-99"), /no longer in the list/u);
    assert.throws(() => call("set-polling", "yes"), /on or off/u);
    assert.throws(() => call("reboot"), /Unknown page command/u);
    assert.throws(
      () =>
        harness.instance.call!(
          "page.other",
          page("add"),
          harness.execution(),
        ),
      /Unknown page command/u,
    );
    const cancelled = new AbortController();
    cancelled.abort();
    assert.throws(() => call("add", null, cancelled.signal));
    assert.equal(harness.states.length, published);
  } finally {
    await harness.instance.dispose();
  }
});
