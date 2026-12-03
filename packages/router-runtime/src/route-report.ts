import { z } from "zod";
import type { ModuleJsonValue } from "@hubble/module-sdk";
import type { RouterConnectionManagerContract } from "./connection-contract.js";

/**
 * What a router has on its outputs, for another module to check a route it asked for was made,
 * as TSL Tally's Routing tab does (Dec 2026).
 *
 * Two parts, so nothing large crosses Hubble however big the router is:
 * - the router publishes `routes` v1 as `{ ready, revision }` whenever a crosspoint changes or it
 *   connects or drops: a signal that something changed, never the table itself;
 * - a peer that cares asks (`query` on `routes` v1) for just the outputs and levels it uses, at
 *   most 512 at a time, and gets the source the router reports on each, or null.
 *
 * The sources are what the router itself reported, read from the same route map that confirms
 * this module's own routes, never a route still on its way.
 */
export const ROUTES_DATA_ID = "routes";
export const ROUTES_DATA_VERSION = 1;
export const MAX_ROUTE_TARGETS = 512;

const address = z.int().positive().max(65536);
export const RoutesQuerySchema = z.strictObject({
  targets: z
    .array(
      z.strictObject({
        destination: address,
        level: z.int().positive().max(256),
      }),
    )
    .max(MAX_ROUTE_TARGETS),
});
export type RoutesQuery = z.infer<typeof RoutesQuerySchema>;

export interface RoutesReport {
  readonly ready: boolean;
  readonly revision: number;
  readonly routes: readonly {
    destination: number;
    level: number;
    source: number | null;
  }[];
}

/** The answer to one `routes` query. A router that can't read its routes says so. */
export function routesReport(
  manager: RouterConnectionManagerContract,
  connectionId: string,
  ready: boolean,
  revision: number,
  input: unknown,
): ModuleJsonValue {
  const { targets } = RoutesQuerySchema.parse(input ?? { targets: [] });
  if (!manager.routeSource)
    throw new Error("This router can't report its routes");
  const routeSource = manager.routeSource.bind(manager);
  const routes = targets.map(({ destination, level }) => ({
    destination,
    level,
    // A router that isn't connected has no routes to report: what it last said may be stale.
    source: ready ? routeSource(connectionId, destination, level) : null,
  }));
  return {
    ready,
    revision,
    routes,
  } satisfies RoutesReport as unknown as ModuleJsonValue;
}

/**
 * Publishes `{ ready, revision }` when routes change or readiness flips. A burst of crosspoint
 * changes (a salvo, a full read on connect) is one publish, `delayMs` after the first change.
 * Nothing runs while nothing changes.
 */
export function createRoutesPublisher(
  publish: (value: ModuleJsonValue) => void,
  readiness: () => boolean,
  delayMs = 25,
) {
  let revision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastReady: boolean | undefined;
  let closed = false;
  const flush = () => {
    timer = undefined;
    if (closed) return;
    lastReady = readiness();
    publish({ ready: lastReady, revision });
  };
  const schedule = () => {
    if (closed || timer) return;
    timer = setTimeout(flush, delayMs);
    timer.unref?.();
  };
  return {
    /** The revision the next answer carries. */
    revision: () => revision,
    /** A crosspoint changed, or the routes were read again. */
    changed() {
      revision++;
      schedule();
    },
    /** The connection's state changed: publishes only when readiness flipped. */
    checkReady() {
      if (readiness() !== lastReady) {
        revision++;
        schedule();
      }
    },
    close() {
      closed = true;
      clearTimeout(timer);
      timer = undefined;
    },
  };
}
