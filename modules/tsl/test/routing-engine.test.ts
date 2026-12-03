import { describe, expect, it, vi } from "vitest";
import {
  program,
  RoutingEngine,
  type Mapping,
  type Tally,
} from "../src/routing-engine.js";
const rows: Mapping[] = [1, 2].map((address) => ({
  id: `camera-${address}`,
  values: {
    name: `Camera ${address}`,
    enabled: true,
    receiver: "tsl",
    screen: 0,
    address,
    indicator: "default",
    router: "router",
    source: address,
    destination: 1,
    level: 1,
  },
}));
const tally = (first: boolean, second: boolean): Tally => ({
  phase: "listening",
  protocol: "3.1",
  displays: [first, second].map((on, i) => [
    0,
    i + 1,
    on ? 2 : 0,
    0,
    0,
    0,
    true,
    i + 1,
  ]),
});
function fixture(route = vi.fn(async () => "Submitted")) {
  const engine = new RoutingEngine(
    structuredClone(rows),
    true,
    route,
    () => {},
  );
  engine.routers.set("router", { ready: true, approved: true });
  const update = (data: Tally, dispatch = true) => {
    engine.tallies.set("tsl", data);
    engine.evaluate(dispatch);
  };
  return { engine, route, update };
}
describe("routing decisions, as TALLY Switch made them", () => {
  it("holds startup tally, routes a fresh winner once, and never replays repeated packets", async () => {
    const { route, update } = fixture();
    update(tally(true, false));
    update(tally(true, false));
    expect(route).not.toHaveBeenCalled();
    update(tally(false, true));
    await vi.waitFor(() => expect(route).toHaveBeenCalledTimes(1));
    expect(route).toHaveBeenCalledWith({
      router: "router",
      source: 2,
      destination: 1,
      level: 1,
    });
    update(tally(false, true));
    expect(route).toHaveBeenCalledTimes(1);
  });
  it("holds unknown, stale, conflicting, and all-off inputs", () => {
    const { engine, route, update } = fixture();
    update(tally(true, false));
    const stale = tally(false, true);
    stale.displays[0]![6] = false;
    update(stale);
    expect(engine.statuses[0]?.values.status).toContain("every mapped camera");
    update(tally(true, true));
    expect(engine.statuses[0]?.values.status).toContain("multiple cameras");
    update(tally(false, false));
    expect(engine.statuses[0]?.values.status).toContain("no camera");
    expect(route).not.toHaveBeenCalled();
  });
  it("requires a ready router and an explicit action approval", () => {
    const { engine, route, update } = fixture();
    update(tally(true, false));
    engine.routers.set("router", { ready: true, approved: false });
    update(tally(false, true));
    expect(route).not.toHaveBeenCalled();
    expect(engine.statuses[1]?.values.status).toBe(
      "Holding · router unavailable",
    );
    engine.routers.set("router", { ready: false, approved: true });
    update(tally(false, true));
    expect(route).not.toHaveBeenCalled();
  });
  it("does not catch up to a winner that changed while the router was away", async () => {
    const { engine, route, update } = fixture();
    update(tally(true, false));
    engine.routers.set("router", { ready: false, approved: true });
    engine.evaluate(false);
    update(tally(false, true));
    engine.routers.set("router", { ready: true, approved: true });
    engine.evaluate(false);
    // A repeated packet after the router returns is not a fresh tally change.
    update(tally(false, true));
    await Promise.resolve();
    expect(route).not.toHaveBeenCalled();
    expect(engine.statuses[1]?.values.status).toBe(
      "Holding · router ready; waiting for a tally change",
    );
    update(tally(true, false));
    await vi.waitFor(() => expect(route).toHaveBeenCalledTimes(1));
    expect(route).toHaveBeenCalledWith({
      router: "router",
      source: 1,
      destination: 1,
      level: 1,
    });
  });
  it("does not catch up when the router finishes connecting after startup", async () => {
    const { engine, route, update } = fixture();
    engine.routers.set("router", { ready: false, approved: true });
    update(tally(true, false), false);
    update(tally(false, true));
    engine.routers.set("router", { ready: true, approved: true });
    engine.evaluate(false);
    update(tally(false, true));
    await Promise.resolve();
    expect(route).not.toHaveBeenCalled();
    update(tally(true, false));
    await vi.waitFor(() => expect(route).toHaveBeenCalledTimes(1));
  });
  it("does not catch up after an action approval is restored", async () => {
    const { engine, route, update } = fixture();
    update(tally(true, false));
    engine.routers.set("router", { ready: true, approved: false });
    update(tally(false, true));
    engine.routers.set("router", { ready: true, approved: true });
    update(tally(false, true));
    await Promise.resolve();
    expect(route).not.toHaveBeenCalled();
  });
  it("does not retry an uncertain failure until a new program transition", async () => {
    const route = vi.fn(async () => {
      throw new Error("timeout");
    });
    const { engine, update } = fixture(route);
    update(tally(true, false));
    update(tally(false, true));
    await vi.waitFor(() =>
      expect(engine.statuses[1]?.values.status).toContain("timeout"),
    );
    for (let i = 0; i < 10; i++) update(tally(false, true));
    expect(route).toHaveBeenCalledTimes(1);
  });
  it("baselines new receiver generations instead of replaying the latest winner", () => {
    const { engine, route, update } = fixture();
    update(tally(true, false));
    engine.baseline("tsl");
    update(tally(false, true), false);
    update(tally(false, true));
    expect(route).not.toHaveBeenCalled();
  });
  it("explicit follow catches up, and unfollow prevents subsequent routes", async () => {
    const { engine, route, update } = fixture();
    update(tally(true, false));
    engine.setFollowing(true);
    await vi.waitFor(() => expect(route).toHaveBeenCalledTimes(1));
    engine.setFollowing(false);
    update(tally(false, true));
    expect(route).toHaveBeenCalledTimes(1);
  });
  it("serializes changing winners behind an unsettled route", async () => {
    let finish!: (value: string) => void;
    const route = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            finish = resolve;
          }),
      )
      .mockResolvedValue("Submitted");
    const { update } = fixture(route);
    update(tally(true, false));
    update(tally(false, true));
    update(tally(true, false));
    expect(route).toHaveBeenCalledTimes(1);
    finish("Submitted");
    await vi.waitFor(() => expect(route).toHaveBeenCalledTimes(2));
  });
  it("stopping with a route in flight prevents any queued winner replay", async () => {
    let finish!: (value: string) => void;
    const route = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    );
    const { engine, update } = fixture(route);
    update(tally(true, false));
    update(tally(false, true));
    update(tally(true, false));
    engine.close();
    finish("Submitted");
    await Promise.resolve();
    expect(route).toHaveBeenCalledTimes(1);
  });
  it("uses newest broadcast values and rejects indicator/version mismatches", () => {
    const data = tally(true, false);
    data.displays.push([65535, 65535, 0, 0, 0, 0, true, 10]);
    expect(program(data, rows[0]!.values)).toBe(false);
    expect(program(data, { ...rows[0]!.values, indicator: "text" })).toBeNull();
    expect(
      program(
        { ...data, protocol: "5.0", displays: [[5, 10, 0, 0, 1, 0, true, 1]] },
        { ...rows[0]!.values, screen: 5, address: 10 },
      ),
    ).toBe(true);
  });
});

// Dec 2026: "just cause its tallied doesn't mean the route has been made". The engine reads what
// each router reports on its outputs and says whether the camera on air is really there.
describe("Router shows: whether the router really made the route", () => {
  function confirming(options: { reports?: boolean } = {}) {
    let now = 1_000_000;
    const changed = vi.fn();
    const route = vi.fn(async () => "Sent");
    const engine = new RoutingEngine(
      structuredClone(rows),
      true,
      route,
      changed,
      () => now,
    );
    engine.routers.set("router", { ready: true, approved: true });
    const sources = new Map<string, number | null>([["1:1", 1]]);
    const report = (ready = true) =>
      engine.reports.set(
        "router",
        options.reports === false
          ? { reports: false }
          : { reports: true, ready, sources: new Map(sources) },
      );
    report();
    const shows = (index: number) => {
      const values = engine.statuses[index]!.values;
      return [values.router, values.routerTone, values.onOutput];
    };
    return {
      engine,
      route,
      changed,
      shows,
      setNow: (value: number) => (now = value),
      advance: (ms: number) => (now += ms),
      routerHas: (source: number | null) => {
        sources.set("1:1", source);
        report();
        engine.evaluate(false);
      },
      report,
      update: (data: Tally, dispatch = true) => {
        engine.tallies.set("tsl", data);
        engine.evaluate(dispatch);
      },
    };
  }

  it("is green once the router shows the camera on air, amber while waiting, red after 3 s", async () => {
    vi.useFakeTimers();
    try {
      const t = confirming();
      // Camera 1 on air at startup and the router already has it: routed, nothing sent.
      t.update(tally(true, false));
      expect(t.shows(0)).toEqual(["✓ Routed · source 1", "ok", true]);
      expect(t.shows(1)).toEqual(["Output 1 has Camera 1", "idle", false]);
      expect(t.engine.problem).toBe("");

      // Cut to camera 2: its route is sent, and until the router shows it, it is waiting.
      t.update(tally(false, true));
      await vi.waitFor(() => expect(t.route).toHaveBeenCalledTimes(1));
      expect(t.shows(1)).toEqual(["Waiting for the router", "wait", false]);
      // Camera 1 is still on the output, off air.
      expect(t.shows(0)).toEqual(["On output 1 · not on air", "wait", true]);
      expect(t.engine.problem).toBe("");
      expect(t.engine.lastSent).toMatchObject({
        rowId: "camera-2",
        source: 2,
        destination: 1,
      });

      // Three seconds with no change on the router: not routed, with nothing else happening.
      t.advance(3000);
      await vi.advanceTimersByTimeAsync(3001);
      expect(t.shows(1)).toEqual([
        "✗ Not routed · shows source 1",
        "bad",
        false,
      ]);
      expect(t.engine.problem).toBe(
        "Camera 2 not routed: output 1 shows source 1",
      );
      // Nothing is sent again because of it.
      expect(t.route).toHaveBeenCalledTimes(1);

      // The router catches up: green, and camera 1 reads as no longer on the output.
      t.routerHas(2);
      expect(t.shows(1)).toEqual(["✓ Routed · source 2", "ok", true]);
      expect(t.shows(0)).toEqual(["Output 1 has Camera 2", "idle", false]);
      expect(t.engine.problem).toBe("");
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("turns red at once when someone else changes the output after the route was made", async () => {
    const t = confirming();
    t.update(tally(true, false));
    t.update(tally(false, true));
    await vi.waitFor(() => expect(t.route).toHaveBeenCalledTimes(1));
    t.routerHas(2);
    expect(t.shows(1)[1]).toBe("ok");
    t.advance(60_000);
    // A panel or another system puts source 9 on the output.
    t.routerHas(9);
    expect(t.shows(1)).toEqual(["✗ Not routed · shows source 9", "bad", false]);
    expect(t.shows(0)).toEqual(["Output 1 has source 9", "idle", false]);
    expect(t.route).toHaveBeenCalledTimes(1);
  });

  it("is red at once when the route failed, and says when the router shows nothing", async () => {
    const t = confirming();
    t.route.mockRejectedValueOnce(new Error("Router did not answer"));
    t.update(tally(true, false));
    t.update(tally(false, true));
    await vi.waitFor(() =>
      expect(t.engine.statuses[1]?.values.status).toContain("Route failed"),
    );
    expect(t.shows(1)).toEqual(["✗ Not routed · shows source 1", "bad", false]);
    t.routerHas(null);
    expect(t.shows(1)).toEqual([
      "✗ Not routed · shows no source",
      "bad",
      false,
    ]);
    expect(t.shows(0)).toEqual(["Output 1 has no source", "idle", false]);
  });

  it("names a router that reports no routes, one not connected, and one not read yet", () => {
    const older = confirming({ reports: false });
    older.update(tally(true, false));
    expect(older.shows(0)).toEqual([
      "Router doesn't report routes",
      "idle",
      false,
    ]);
    const offline = confirming();
    offline.report(false);
    offline.update(tally(true, false));
    expect(offline.shows(0)).toEqual(["Router not connected", "idle", false]);
    const unread = confirming();
    unread.engine.reports.set("router", {
      reports: true,
      ready: true,
      sources: new Map(),
    });
    unread.update(tally(true, false));
    expect(unread.shows(0)).toEqual(["Reading the router", "idle", false]);
  });

  it("checks only what routing wants: not following, the on-air camera's output is just described", () => {
    const t = confirming();
    t.engine.setFollowing(false);
    t.update(tally(false, true));
    // Camera 2 is on air but nothing routes while not following: no red, just what the output has.
    expect(t.shows(1)).toEqual(["Output 1 has Camera 1", "idle", false]);
    expect(t.shows(0)).toEqual(["On output 1 · not on air", "wait", true]);
    expect(t.engine.problem).toBe("");
  });

  it("names the worst problem and how many more there are", () => {
    const four: Mapping[] = [1, 2, 3, 4].map((address) => ({
      id: `camera-${address}`,
      values: {
        ...rows[0]!.values,
        name: `Camera ${address}`,
        address,
        source: address,
        destination: address,
      },
    }));
    const engine = new RoutingEngine(
      four,
      true,
      async () => "Sent",
      () => {},
      () => 0,
    );
    engine.routers.set("router", { ready: true, approved: true });
    engine.reports.set("router", {
      reports: true,
      ready: true,
      sources: new Map([
        ["1:1", 9],
        ["2:1", 9],
        ["3:1", 3],
        ["4:1", 9],
      ]),
    });
    engine.tallies.set("tsl", {
      phase: "listening",
      protocol: "3.1",
      displays: [1, 2, 3, 4].map((address) => [
        0,
        address,
        2,
        0,
        0,
        0,
        true,
        address,
      ]),
    });
    engine.evaluate(false);
    expect(engine.problem).toBe(
      "Camera 1 not routed: output 1 shows source 9 · 2 more not routed",
    );
    expect(engine.statuses[2]?.values.routerTone).toBe("ok");
  });
});
