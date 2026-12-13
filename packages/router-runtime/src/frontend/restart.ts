import { MODULE_RESTARTING_MESSAGE } from "@hubble/module-sdk/frontend";
import { failureReason } from "./failure-toast.js";
import type { PageBridge } from "./page-client.js";

/**
 * The Router page stays open while its module restarts (`restart: 'keep-open'`), for example
 * after Save and reconnect. Meanwhile Hubble fails every call with "Module is restarting", and
 * once the new run answers it tells the page through `onRestart`.
 *
 * The route stream follows by itself: its poll fails (the old run's calls end with "Module is
 * restarting", and the new run knows no session of the old one), it opens again, and opening
 * waits here until the new run answers.
 */
export type RestartBridge = PageBridge & {
  readonly onRestart?: ((listener: () => void) => () => void) | undefined;
};

/** Whether a call failed only because the module is between two runs. */
export function isRestarting(error: unknown): boolean {
  return failureReason(error) === MODULE_RESTARTING_MESSAGE;
}

/** How long opening the stream waits for the module to come back before it fails as before. */
const WAIT_MS = 30_000;
/** Asks again this often, as well as on `onRestart`: Hubble's window hears of a new run late. */
const AGAIN_MS = 500;

/**
 * The route stream's bridge: opening the stream waits through a restart and asks again, so the
 * page shows the stream opening rather than "Route stream unavailable" for the moment the
 * module is between runs. `open` only reads; every other command goes through as it is, and
 * one that changes the router fails as it would have, for the operator to try again.
 */
export function openThroughRestart(bridge: RestartBridge): PageBridge {
  const next = (): Promise<void> =>
    new Promise((resolve) => {
      let stop: (() => void) | undefined;
      const done = () => {
        clearTimeout(timer);
        stop?.();
        resolve();
      };
      const timer = setTimeout(done, AGAIN_MS);
      try {
        stop = bridge.onRestart?.(done);
      } catch {
        // The page has closed: the next call says so.
      }
    });
  const call: PageBridge["call"] = async (command, value) => {
    const started = Date.now();
    for (;;) {
      try {
        return await bridge.call(command, value);
      } catch (error) {
        if (
          command !== "open" ||
          !isRestarting(error) ||
          Date.now() - started > WAIT_MS
        )
          throw error;
        await next();
      }
    }
  };
  return { call };
}
