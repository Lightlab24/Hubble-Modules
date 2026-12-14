import { afterEach, expect, it, vi } from "vitest";
import { MODULE_RESTARTING_MESSAGE } from "@hubble/module-sdk/frontend";
import { openThroughRestart } from "../src/frontend/restart.js";

afterEach(() => {
  vi.useRealTimers();
});

const restarting = () => Promise.reject(new Error(MODULE_RESTARTING_MESSAGE));

it("opens the route stream again once the module's new run answers, on onRestart", async () => {
  const listeners = new Set<() => void>();
  const call = vi
    .fn()
    .mockImplementationOnce(restarting)
    .mockResolvedValueOnce({ bootstrap: "new run" });
  const bridge = openThroughRestart({
    call,
    onRestart: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });
  const opened = bridge.call("open");
  await vi.waitFor(() => expect(listeners.size).toBe(1));
  for (const listener of [...listeners]) listener();
  await expect(opened).resolves.toEqual({ bootstrap: "new run" });
  expect(call).toHaveBeenCalledTimes(2);
  expect(listeners.size).toBe(0);
});

it("asks again by itself when Hubble's window hears of the new run late", async () => {
  vi.useFakeTimers();
  const call = vi
    .fn()
    .mockImplementationOnce(restarting)
    .mockImplementationOnce(restarting)
    .mockResolvedValueOnce("opened");
  const opened = openThroughRestart({ call }).call("open");
  await vi.advanceTimersByTimeAsync(1_000);
  await expect(opened).resolves.toBe("opened");
  expect(call).toHaveBeenCalledTimes(3);
});

it("lets every other command fail as it would have, and stops waiting after 30 seconds", async () => {
  vi.useFakeTimers();
  const call = vi.fn().mockImplementation(restarting);
  const bridge = openThroughRestart({ call });
  // A route or a save is not sent again behind the operator's back.
  await expect(bridge.call("route", { destination: 1 })).rejects.toThrow(
    MODULE_RESTARTING_MESSAGE,
  );
  expect(call).toHaveBeenCalledTimes(1);
  const opened = bridge.call("open");
  const failed = expect(opened).rejects.toThrow(MODULE_RESTARTING_MESSAGE);
  await vi.advanceTimersByTimeAsync(31_000);
  await failed;
  // Any other failure of opening is the stream's own, at once.
  call.mockRejectedValueOnce(new Error("Router page session is unavailable"));
  await expect(bridge.call("open")).rejects.toThrow(
    "Router page session is unavailable",
  );
});
