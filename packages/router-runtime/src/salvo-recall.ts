import { randomUUID } from "node:crypto";
import type { RouterConnectionManagerContract } from "./connection-contract.js";
import {
  MAX_ROUTER_COMMAND_TARGETS,
  MAX_ROUTER_TAKE_MAPPINGS,
  RouteCrosspointsRequestSchema,
  type RouteCrosspointsRequest,
} from "./page-contract.js";
import { salvoMappings, type Salvo, type SalvoMapping } from "./salvos.js";

type RecallManager = Pick<
  RouterConnectionManagerContract,
  "queryRouteDestinations" | "routeCrosspoints"
>;

const OUTCOME_REASONS: Readonly<Record<string, string>> = {
  nak: "the router refused it",
  timeout: "the router didn't answer in time",
  conflict: "a route changed before it could be sent",
  not_attempted: "it wasn't sent",
};

const REJECTION_REASONS: Readonly<Record<string, string>> = {
  connection_unavailable: "the router connection is unavailable",
  disabled: "the router connection is off",
  disconnected: "the router is disconnected",
  not_synchronized: "the router's routes aren't read yet",
  stale_generation: "the router's routes changed; try again",
  target_conflict: "routes changed while it was sent; try again",
  target_busy: "a route on it is still being confirmed",
  invalid_source: "a source is outside the router's loaded range",
  invalid_destination: "a destination is outside the router's loaded range",
  invalid_level: "a level is outside the router's levels",
  duplicate_target: "a destination level appears twice",
  capacity_exceeded: "it is too large for one Take",
  operation_capacity_exceeded: "too many Takes are running",
};

/** Routes changed between the read and the send; reading again usually settles it. */
const RETRY_ONCE = new Set(["stale_generation", "target_conflict"]);

/**
 * Send every route of a salvo as one Take (or a few, past one Take's limits). Each route
 * says which source it replaces, so a route that changed in between is refused, not overwritten
 * blind; that refusal is read again and sent once more.
 */
export async function recallSalvo(
  manager: RecallManager,
  connectionId: string,
  salvo: Salvo,
  signal?: AbortSignal,
): Promise<void> {
  const mappings = salvoMappings(salvo);
  if (mappings.length === 0)
    throw new Error(`${salvo.name} has no routes to recall`);
  for (const chunk of takeChunks(mappings)) {
    for (let attempt = 0; ; attempt++) {
      signal?.throwIfAborted();
      const request = salvoRequest(manager, connectionId, chunk);
      const result = await manager.routeCrosspoints(request);
      if (result.status === "rejected") {
        if (attempt === 0 && RETRY_ONCE.has(result.code)) continue;
        throw new Error(
          `${salvo.name} wasn't recalled: ${REJECTION_REASONS[result.code] ?? "the router refused it"}`,
        );
      }
      const failed = result.outcomes.filter(
        ({ outcome }) =>
          outcome !== "acknowledged" && outcome !== "already_confirmed",
      );
      if (failed.length > 0) {
        const destinations = [
          ...new Set(failed.map(({ destination }) => destination)),
        ].sort((left, right) => left - right);
        throw new Error(
          `${salvo.name} was only partly recalled: destination ${destinations.join(", ")} failed because ${OUTCOME_REASONS[failed[0]!.outcome] ?? "the route failed"}`,
        );
      }
      break;
    }
  }
}

/** One Take holds 256 mappings and 4096 crosspoints. */
export function takeChunks(
  mappings: readonly SalvoMapping[],
): readonly (readonly SalvoMapping[])[] {
  const chunks: SalvoMapping[][] = [];
  let current: SalvoMapping[] = [];
  let targets = 0;
  for (const mapping of mappings) {
    if (
      current.length > 0 &&
      (current.length >= MAX_ROUTER_TAKE_MAPPINGS ||
        targets + mapping.levels.length > MAX_ROUTER_COMMAND_TARGETS)
    ) {
      chunks.push(current);
      current = [];
      targets = 0;
    }
    current.push(mapping);
    targets += mapping.levels.length;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

/** Reads what each route replaces, all in one turn so it matches one route version. */
function salvoRequest(
  manager: RecallManager,
  connectionId: string,
  mappings: readonly SalvoMapping[],
): RouteCrosspointsRequest {
  let version: RouteCrosspointsRequest["version"] | null = null;
  const current = new Map<number, ReadonlyMap<number, number>>();
  for (const destination of new Set(mappings.map((item) => item.destination))) {
    const page = manager.queryRouteDestinations(connectionId, {
      afterAddress: destination === 1 ? null : destination - 1,
      limit: 1,
      search: null,
      source: null,
      levels: [],
    });
    version ??= page.version as RouteCrosspointsRequest["version"];
    const entry = page.entries[0];
    current.set(
      destination,
      new Map(
        entry?.address === destination
          ? entry.routes.map(({ level, source }) => [level, source])
          : [],
      ),
    );
  }
  return RouteCrosspointsRequestSchema.parse({
    operationId: randomUUID(),
    connectionId,
    version,
    mappings: mappings.map(({ destination, source, levels }) => ({
      mappingId: randomUUID(),
      source,
      destination,
      levels,
      expected: levels.map((level) => ({
        level,
        source: current.get(destination)?.get(level) ?? null,
      })),
    })),
  });
}
