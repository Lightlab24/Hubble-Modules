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

/** A route of a salvo that didn't reach the router, and why, in the operator's words. */
export interface SalvoRecallFailure {
  readonly destination: number;
  readonly source: number;
  readonly levels: readonly number[];
  readonly reason: string;
}

/**
 * What one recall did. `failed` lists the routes the router refused or never answered for;
 * `skipped` the destinations left alone because the router has them locked; `message` says it
 * in one line (null when every route went).
 */
export interface SalvoRecallReport {
  readonly failed: readonly SalvoRecallFailure[];
  readonly skipped: readonly number[];
  readonly message: string | null;
}

/**
 * Send every route of a salvo as one Take (or a few, past one Take's limits). Each route says
 * which source it replaces, so a route that changed in between is refused, not overwritten blind;
 * that refusal is read again and sent once more. A destination in `skip` (locked on the router) is
 * left alone. A refusal never throws: it comes back in the report, route by route, so the page can
 * show it in the routes' own cells. Only an empty salvo, or a cancelled call, throws.
 */
export async function sendSalvo(
  manager: RecallManager,
  connectionId: string,
  salvo: Salvo,
  options: {
    readonly signal?: AbortSignal | undefined;
    readonly skip?: ReadonlySet<number> | undefined;
  } = {},
): Promise<SalvoRecallReport> {
  const { signal, skip } = options;
  const all = salvoMappings(salvo);
  if (all.length === 0) throw new Error(`${salvo.name} has no routes to recall`);
  const mappings = all.filter(({ destination }) => skip?.has(destination) !== true);
  const skipped = [
    ...new Set(
      all
        .filter(({ destination }) => skip?.has(destination) === true)
        .map(({ destination }) => destination),
    ),
  ].sort((left, right) => left - right);
  const failed: SalvoRecallFailure[] = [];
  let refusal: string | null = null;
  for (const chunk of takeChunks(mappings)) {
    for (let attempt = 0; ; attempt++) {
      signal?.throwIfAborted();
      let result: Awaited<ReturnType<RecallManager["routeCrosspoints"]>>;
      let request: RouteCrosspointsRequest;
      try {
        request = salvoRequest(manager, connectionId, chunk);
        result = await manager.routeCrosspoints(request);
      } catch (error) {
        signal?.throwIfAborted();
        // The connection itself is away: nothing in this part went.
        const reason = errorText(error);
        refusal ??= reason;
        failed.push(...chunk.map((mapping) => ({ ...mapping, reason })));
        break;
      }
      if (result.status === "rejected") {
        if (attempt === 0 && RETRY_ONCE.has(result.code)) continue;
        const reason = REJECTION_REASONS[result.code] ?? "the router refused it";
        refusal ??= reason;
        failed.push(...chunk.map((mapping) => ({ ...mapping, reason })));
        break;
      }
      const byMapping = new Map<string, SalvoMapping>(
        request.mappings.map((mapping, index) => [String(mapping.mappingId), chunk[index]!]),
      );
      const levels = new Map<string, { levels: number[]; reason: string }>();
      for (const { mappingId: id, level, outcome } of result.outcomes) {
        if (outcome === "acknowledged" || outcome === "already_confirmed") continue;
        const mappingId = String(id);
        const entry = levels.get(mappingId) ?? {
          levels: [],
          reason: OUTCOME_REASONS[outcome] ?? "the route failed",
        };
        entry.levels.push(level);
        levels.set(mappingId, entry);
      }
      for (const [mappingId, entry] of levels) {
        const mapping = byMapping.get(mappingId);
        if (mapping === undefined) continue;
        failed.push({
          destination: mapping.destination,
          source: mapping.source,
          levels: [...entry.levels].sort((left, right) => left - right),
          reason: entry.reason,
        });
      }
      break;
    }
  }
  return { failed, skipped, message: recallMessage(salvo.name, mappings.length, failed, refusal) };
}

/** One line for a recall: null when every route went. */
function recallMessage(
  name: string,
  sent: number,
  failed: readonly SalvoRecallFailure[],
  refusal: string | null,
): string | null {
  if (failed.length === 0) return null;
  if (refusal !== null && failed.length >= sent) return `${name} wasn't recalled: ${refusal}`;
  const destinations = [...new Set(failed.map(({ destination }) => destination))].sort(
    (left, right) => left - right,
  );
  return `${name} was only partly recalled: destination ${destinations.join(", ")} failed because ${failed[0]!.reason}`;
}

/**
 * A Button Matrix key's recall, as before the page showed failures in their cells: every route,
 * locked or not, and a refusal throws with the words the key shows.
 */
export async function recallSalvo(
  manager: RecallManager,
  connectionId: string,
  salvo: Salvo,
  signal?: AbortSignal,
): Promise<void> {
  const report = await sendSalvo(manager, connectionId, salvo, { signal });
  if (report.message !== null) throw new Error(report.message);
}

function errorText(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/^(?:[A-Z][A-Za-z]*)?Error:\s*/u, "").trim() || "the router refused it";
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
