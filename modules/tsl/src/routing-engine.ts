import { z } from "zod";

export const indicators = [
  "default",
  "flag1",
  "flag2",
  "flag3",
  "flag4",
  "left",
  "text",
  "right",
] as const;
export const rowsSchema = z
  .array(
    z.object({
      id: z.string().min(1).max(96),
      values: z.object({
        name: z.string().max(160),
        enabled: z.boolean(),
        receiver: z.string(),
        screen: z.int().min(0).max(65534),
        address: z.int().min(0).max(65534),
        indicator: z.enum(indicators),
        router: z.string(),
        source: z.int().min(1).max(65536),
        destination: z.int().min(1).max(65536),
        level: z.int().min(1).max(256),
      }),
    }),
  )
  .max(512);
export type Mapping = z.infer<typeof rowsSchema>[number];
export const tallySchema = z.object({
  phase: z.string(),
  protocol: z.enum(["3.1", "5.0"]),
  displays: z
    .array(
      z.tuple([
        z.int().min(0).max(65535),
        z.int().min(0).max(65535),
        z.int().min(0).max(15),
        z.int().min(0).max(3),
        z.int().min(0).max(3),
        z.int().min(0).max(3),
        z.boolean(),
        z.int().nonnegative(),
      ]),
    )
    .max(4096),
});
export type Tally = z.infer<typeof tallySchema>;
export type Route = {
  router: string;
  source: number;
  destination: number;
  level: number;
};
/**
 * What a router reports on its outputs (its `routes` v1), as this module last read it: whether
 * it reports routes at all, whether it is connected, and the source on each output and level
 * asked (`routeKey`), null when it reports none. A router that hasn't answered yet has no entry.
 */
export type RouteReport =
  | { readonly reports: false }
  | {
      readonly reports: true;
      readonly ready: boolean;
      readonly sources: ReadonlyMap<string, number | null>;
    };
export const routeKey = (destination: number, level: number): string =>
  `${destination}:${level}`;
/** How long a sent route may go unconfirmed before the camera reads as not routed. */
export const CONFIRM_MS = 3000;
/** "Router shows": green made, amber waiting or off air on the output, red not made. */
export type RouterTone = "ok" | "wait" | "bad" | "idle";
/** A route this module sent, for the camera it was for. */
export interface SentRoute {
  readonly rowId: string;
  readonly source: number;
  readonly destination: number;
  readonly level: number;
  readonly at: number;
  failed: boolean;
}
export type RowStatus = {
  id: string;
  values: {
    status: string;
    program: string;
    /** What the router has on this camera's output, in words. */
    router: string;
    routerTone: RouterTone;
    /** The router has this camera's source on its output now. */
    onOutput: boolean;
  };
};
export function program(
  tally: Tally | undefined,
  row: Mapping["values"],
): boolean | null {
  if (!tally || tally.phase !== "listening") return null;
  if (tally.protocol === "3.1" && (row.screen !== 0 || row.address > 126))
    return null;
  const entry = tally.displays
    .filter(
      (d) =>
        (d[0] === row.screen || d[0] === 65535) &&
        (d[1] === row.address || d[1] === 65535),
    )
    .sort((a, b) => b[7] - a[7])[0];
  if (!entry?.[6]) return null;
  if (tally.protocol === "3.1") {
    if (row.indicator !== "default" && !row.indicator.startsWith("flag"))
      return null;
    return !!(
      entry[2] &
      (1 <<
        (row.indicator === "default" ? 1 : Number(row.indicator.slice(4)) - 1))
    );
  }
  const index =
    row.indicator === "left"
      ? 3
      : row.indicator === "default" || row.indicator === "text"
        ? 4
        : row.indicator === "right"
          ? 5
          : null;
  return index === null ? null : entry[index] === 1;
}

/**
 * One decision per output. Uncertain results and reconnects never replay a command.
 * Carried over unchanged from TALLY Switch 1.1.7 when it was merged into TSL Tally; here every
 * camera's "receiver" is this module itself.
 */
export class RoutingEngine {
  readonly tallies = new Map<string, Tally>();
  readonly routers = new Map<string, { ready: boolean; approved: boolean }>();
  private readonly attempts = new Map<
    string,
    { signature: string; status: string }
  >();
  private readonly initialized = new Set<string>();
  private readonly inFlight = new Set<string>();
  private closed = false;
  private generation = 0;
  /** Each router's report of its outputs, by router binding. */
  readonly reports = new Map<string, RouteReport>();
  /** The last route sent for each output, by the same key as decisions. */
  readonly sent = new Map<string, SentRoute>();
  /** The newest route sent, for the line under the sheet. */
  lastSent: SentRoute | null = null;
  /** The worst routing problem now, in words, or "". */
  problem = "";
  private confirmTimer: ReturnType<typeof setTimeout> | undefined;
  statuses: RowStatus[] = [];
  constructor(
    readonly rows: Mapping[],
    public following: boolean,
    private readonly route: (input: Route) => Promise<string>,
    private readonly changed: () => void,
    private readonly now: () => number = Date.now,
  ) {}
  setFollowing(value: boolean): void {
    this.following = value;
    this.generation++;
    // Explicit operator follow may catch up, unlike automatic startup or reconnection.
    if (value) {
      this.attempts.clear();
      for (const row of this.rows) this.initialized.add(this.key(row));
    }
    this.evaluate(value);
  }
  close(): void {
    this.closed = true;
    this.generation++;
    clearTimeout(this.confirmTimer);
    this.confirmTimer = undefined;
  }
  baseline(bindingId: string): void {
    for (const row of this.rows)
      if (row.values.receiver === bindingId || row.values.router === bindingId)
        this.initialized.delete(this.key(row));
  }
  private key(row: Mapping): string {
    return JSON.stringify([
      row.values.router,
      row.values.destination,
      row.values.level,
    ]);
  }
  evaluate(allowDispatch: boolean): void {
    if (this.closed) return;
    const status = new Map<string, RowStatus>();
    const actives = new Map<string, boolean | null>();
    /** The camera each output should have now: the one on air, while following. */
    const expected = new Map<string, string>();
    const set = (row: Mapping, message: string, active: boolean | null) => {
      actives.set(row.id, active);
      status.set(row.id, {
        id: row.id,
        values: {
          status: message,
          program: active === null ? "Unknown" : active ? "ON AIR" : "Off",
          router: "",
          routerTone: "idle",
          onOutput: false,
        },
      });
    };
    const groups = new Map<string, Mapping[]>();
    for (const row of this.rows) {
      const active = program(this.tallies.get(row.values.receiver), row.values);
      if (!row.values.enabled || !this.following) {
        set(row, this.following ? "Row disabled" : "Unfollowing", active);
        continue;
      }
      const key = this.key(row);
      const group = groups.get(key) ?? [];
      group.push(row);
      groups.set(key, group);
    }
    for (const [key, rows] of groups) {
      const samples = rows.map((row) => ({
        row,
        active: program(this.tallies.get(row.values.receiver), row.values),
      }));
      const active = samples.filter((sample) => sample.active === true);
      const unknown = samples.some(
        (sample) =>
          sample.active === null ||
          !sample.row.values.receiver ||
          !sample.row.values.router,
      );
      if (unknown || active.length !== 1) {
        const message = unknown
          ? "Holding · waiting for every mapped camera"
          : active.length > 1
            ? "Holding · multiple cameras on air"
            : "Holding · no camera on air";
        for (const sample of samples) set(sample.row, message, sample.active);
        // Once all off is observed, the next on-air transition is a fresh decision.
        if (!unknown && active.length === 0) {
          this.initialized.add(key);
          this.attempts.delete(key);
        }
        continue;
      }
      const winner = active[0]!.row;
      expected.set(key, winner.id);
      const signature = JSON.stringify([winner.id, winner.values.source]);
      for (const sample of samples)
        set(sample.row, "Waiting for program tally", sample.active);
      if (!this.initialized.has(key)) {
        this.initialized.add(key);
        this.attempts.set(key, {
          signature,
          status: "Holding · startup tally observed; waiting for a change",
        });
      }
      const router = this.routers.get(winner.values.router);
      if (!router?.ready || !router.approved) {
        // A router that connects, reconnects or regains approval starts fresh, as at startup:
        // the tally it returns to is the baseline, so a change it missed is never caught up.
        this.attempts.set(key, {
          signature,
          status: "Holding · router ready; waiting for a tally change",
        });
        set(winner, "Holding · router unavailable", true);
        continue;
      }
      const previous = this.attempts.get(key);
      if (previous?.signature === signature) {
        set(winner, previous.status, true);
        continue;
      }
      if (!allowDispatch || this.inFlight.has(key)) {
        set(winner, "Holding · waiting for a fresh tally update", true);
        continue;
      }
      const attempt = {
        signature,
        status: `Routing source ${winner.values.source} → output ${winner.values.destination}`,
      };
      this.attempts.set(key, attempt);
      this.inFlight.add(key);
      set(winner, attempt.status, true);
      const sent: SentRoute = {
        rowId: winner.id,
        source: winner.values.source,
        destination: winner.values.destination,
        level: winner.values.level,
        at: this.now(),
        failed: false,
      };
      this.sent.set(key, sent);
      this.lastSent = sent;
      const generation = this.generation;
      void this.route({
        router: winner.values.router,
        source: winner.values.source,
        destination: winner.values.destination,
        level: winner.values.level,
      })
        .then(
          (message) => {
            if (
              !this.closed &&
              this.generation === generation &&
              this.attempts.get(key) === attempt
            )
              attempt.status = message;
          },
          (error) => {
            sent.failed = true;
            if (
              !this.closed &&
              this.generation === generation &&
              this.attempts.get(key) === attempt
            )
              attempt.status = `Route failed · ${error instanceof Error ? error.message.slice(0, 180) : "Unknown result"}`;
          },
        )
        .finally(() => {
          this.inFlight.delete(key);
          this.evaluate(true);
        });
    }
    this.confirm(status, actives, expected);
    this.statuses = this.rows.flatMap((row) => status.get(row.id) ?? []);
    this.changed();
  }

  /**
   * "Router shows": what each camera's router reports on its output, against what routing wants.
   * A camera on air that its output should have is green once the router reports its source,
   * amber for up to CONFIRM_MS after its route was sent, then red. Nothing is ever sent again
   * because of it: this only reads.
   */
  private confirm(
    status: Map<string, RowStatus>,
    actives: ReadonlyMap<string, boolean | null>,
    expected: ReadonlyMap<string, string>,
  ): void {
    const now = this.now();
    let deadline = Infinity;
    const bad: string[] = [];
    for (const row of this.rows) {
      const shown = status.get(row.id);
      if (!shown) continue;
      const v = row.values;
      const look = (router: string, routerTone: RouterTone, onOutput = false) =>
        Object.assign(shown.values, { router, routerTone, onOutput });
      if (!v.router) {
        look("", "idle");
        continue;
      }
      const report = this.reports.get(v.router);
      if (report && !report.reports) {
        look("Router doesn't report routes", "idle");
        continue;
      }
      if (!report?.ready) {
        look("Router not connected", "idle");
        continue;
      }
      const current = report.sources.get(routeKey(v.destination, v.level));
      if (current === undefined) {
        look("Reading the router", "idle");
        continue;
      }
      const onOutput = current === v.source;
      const wanted = expected.get(this.key(row)) === row.id;
      if (onOutput && (wanted || actives.get(row.id) === true)) {
        look(`✓ Routed · source ${v.source}`, "ok", true);
        continue;
      }
      if (wanted) {
        const sent = this.sent.get(this.key(row));
        if (
          sent &&
          sent.rowId === row.id &&
          sent.source === v.source &&
          !sent.failed &&
          now - sent.at < CONFIRM_MS
        ) {
          deadline = Math.min(deadline, sent.at + CONFIRM_MS);
          look("Waiting for the router", "wait");
          continue;
        }
        const shows =
          current === null ? "shows no source" : `shows source ${current}`;
        look(`✗ Not routed · ${shows}`, "bad");
        bad.push(
          `${v.name || "Unnamed camera"} not routed: output ${v.destination} ${shows}`,
        );
        continue;
      }
      if (onOutput) {
        look(`On output ${v.destination} · not on air`, "wait", true);
        continue;
      }
      if (current === null) {
        look(`Output ${v.destination} has no source`, "idle");
        continue;
      }
      const other = this.rows.find(
        (item) =>
          item.values.router === v.router &&
          item.values.destination === v.destination &&
          item.values.level === v.level &&
          item.values.source === current,
      );
      look(
        other
          ? `Output ${v.destination} has ${other.values.name || "an unnamed camera"}`
          : `Output ${v.destination} has source ${current}`,
        "idle",
      );
    }
    this.problem =
      bad.length > 1
        ? `${bad[0]} · ${bad.length - 1} more not routed`
        : (bad[0] ?? "");
    // An unconfirmed route turns red when its time is up, with nothing else changing.
    clearTimeout(this.confirmTimer);
    this.confirmTimer = undefined;
    if (deadline !== Infinity && !this.closed) {
      this.confirmTimer = setTimeout(
        () => {
          this.confirmTimer = undefined;
          this.evaluate(false);
        },
        Math.max(0, deadline - now) + 1,
      );
      this.confirmTimer.unref?.();
    }
  }
}
