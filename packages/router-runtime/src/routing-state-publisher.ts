import type { ModuleContext } from "@hubble/module-sdk";

type PublishState = ModuleContext["publishState"];
type PublishedState = Parameters<PublishState>[0];

export interface RoutingStateOptions {
  /** A simulated router says so in its state, so Hubble can show Simulated instead of Ready. */
  readonly simulated?: boolean;
}

/** Adds the routing document revision and live Button Matrix tour telemetry to published state without restarting the worker. */
export function createRoutingStatePublisher(
  publishState: PublishState,
  options: RoutingStateOptions = {},
) {
  const simulated = options.simulated === true;
  let latest: PublishedState | undefined;
  let revision: string | null = null;
  let matrixKeys: number | undefined;
  let keyPressed = false;
  const send = (state: PublishedState) =>
    // No message is added: Hubble 2.3.0 shows a ready module's message as its connection error.
    publishState({
      ...state,
      values: {
        ...state.values,
        routingGroupsRevision: revision,
        ...(simulated ? { simulated: true } : {}),
        ...(matrixKeys !== undefined ? { matrixKeys } : {}),
        ...(keyPressed ? { keyPressed: true } : {}),
      },
    });
  return {
    publish(state: PublishedState) {
      latest = state;
      send(state);
    },
    setRevision(next: string | null) {
      if (next === revision) return;
      revision = next;
      if (latest) send(latest);
    },
    setMatrixKeys(count: number) {
      const normalized = Math.max(0, Math.trunc(count));
      if (normalized === matrixKeys) return;
      matrixKeys = normalized;
      if (latest) send(latest);
    },
    noteKeyPressed() {
      if (keyPressed) return;
      keyPressed = true;
      if (latest) send(latest);
    },
  };
}
