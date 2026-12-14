import { describe, expect, it } from "vitest";
import {
  routerPhasePresentation,
  takeSummary,
} from "../src/frontend/RouterView.js";
import type { RouterState } from "../src/frontend/router-state.js";

/** The parts of a router's state its connection words read. */
const state = (
  part: Partial<{
    transport: string;
    sync: string;
    resyncRequired: boolean;
    labels: string;
    revision: number;
  }> = {},
) =>
  ({
    transport: part.transport ?? "connected",
    sync: part.sync ?? "ready",
    resyncRequired: part.resyncRequired ?? false,
    labels: part.labels ?? "ready",
    version: { revision: part.revision ?? 7 },
  }) as unknown as RouterState;

describe("the router's connection words are the installed module's (owner decision 15)", () => {
  it("says each state as origin/main does, with the revision in the words", () => {
    const said = (value: RouterState | null, status = "ready") =>
      routerPhasePresentation(value, status as never);
    expect(said(state())).toEqual({ label: "Ready · rev 7", state: "ready" });
    expect(said(state({ labels: "cached" }))).toEqual({
      label: "Ready · rev 7 · cached labels",
      state: "warning",
    });
    expect(said(state({ sync: "synchronizing" }))).toEqual({
      label: "Synchronizing route truth",
      state: "loading",
    });
    expect(said(state({ resyncRequired: true }))).toEqual({
      label: "Synchronizing route truth",
      state: "loading",
    });
    expect(said(state({ sync: "degraded" }))).toEqual({
      label: "Degraded · rev 7",
      state: "failed",
    });
    expect(said(state({ sync: "stale" }))).toEqual({
      label: "Stale · rev 7",
      state: "stale",
    });
    expect(said(state({ transport: "disconnected" }))).toEqual({
      label: "Routes current · controls reconnecting",
      state: "warning",
    });
    expect(said(state({ transport: "disconnected", sync: "stale" }))).toEqual({
      label: "Reconnecting to Router · route truth stale",
      state: "reconnecting",
    });
    expect(said(null)).toEqual({
      label: "Waiting for route truth",
      state: "loading",
    });
    expect(said(null, "connecting").label).toBe("Opening route stream");
    expect(said(null, "failed").label).toBe("Route stream unavailable");
    expect(said(null, "inactive").label).toBe("Inactive");
  });

  it("says why Take is unavailable when nothing is staged, and only the reason when something is", () => {
    expect(takeSummary("0 routes staged", "No routes staged", 0)).toBe(
      "No routes staged · Take unavailable",
    );
    expect(takeSummary("0 routes staged", "Reconnecting", 0)).toBe(
      "0 routes staged · Reconnecting · Take unavailable",
    );
    expect(takeSummary("2 routes staged", "Route truth is stale", 2)).toBe(
      "2 routes staged · Route truth is stale",
    );
    expect(takeSummary("2 routes staged", null, 2)).toBe("2 routes staged");
  });
});
