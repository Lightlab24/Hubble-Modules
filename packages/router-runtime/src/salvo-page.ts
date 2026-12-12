import { z } from "zod";
import type {
  ManagedRouterConnectionSnapshot,
  RouterConnectionManagerContract,
} from "./connection-contract.js";
import { sendSalvo, type SalvoRecallReport } from "./salvo-recall.js";
import type { SalvoStore, SalvoState } from "./salvo-store.js";
import { QUARTZ_SALVO_COUNT } from "./quartz-salvos.js";
import { findSalvo, salvoRoutesKey } from "./salvos.js";
import type { RouterConnectionDefinition } from "./types.js";

/**
 * The Salvos tab's side of the module: the salvos a router keeps itself (recall only), and the
 * page's Recall. Every router keeps Hubble's own salvos in the `router-salvos` document; a page's
 * Recall sends them as routes, and only Recall reaches the router.
 */

/** One salvo the router keeps itself, by its number on the router. */
export interface RouterOwnSalvo {
  readonly number: number;
  readonly name: string;
}

/** The router's own salvos and what the list's heading calls them. */
export interface RouterOwnSalvos {
  readonly label: string;
  readonly salvos: readonly RouterOwnSalvo[];
  /**
   * A Hubble salvo can also be stored as one of these ("Also on router"). Only where the
   * router's published protocol documents how a salvo is stored: Quartz, Evertz AN65 rev 1.4
   * section 3.11. AJA, Blackmagic and Ross publish no salvo write for KUMO, Videohub or Ultrix.
   */
  readonly keeps?: true;
}

/**
 * The salvos a router keeps and this module can already recall (the Button Matrix's recall-salvo
 * keys): KUMO's 1 to 8, with the names the router gives them, and Quartz's system salvos 1 to 32,
 * which it doesn't name. Videohub and Ultrix keep none the module can recall.
 */
export function routerOwnSalvos(
  type: RouterConnectionDefinition["type"],
  snapshot: ManagedRouterConnectionSnapshot | undefined,
): RouterOwnSalvos | null {
  if (type === "aja-kumo") {
    const names = new Map(
      (snapshot?.salvoCatalog ?? []).map(({ address, name }) => [address, name.trim()]),
    );
    return {
      label: "AJA salvos 1–8",
      salvos: Array.from({ length: 8 }, (_, index) => ({
        number: index + 1,
        name: names.get(index + 1) || `Salvo ${String(index + 1)}`,
      })),
    };
  }
  if (type === "evertz-quartz")
    return {
      label: "Quartz salvos 1–32",
      salvos: Array.from({ length: QUARTZ_SALVO_COUNT }, (_, index) => ({
        number: index + 1,
        name: `Salvo ${String(index + 1)}`,
      })),
      keeps: true,
    };
  return null;
}

/** Recall a Hubble salvo by its identity, or one of the router's own by its number. */
export const SalvoRecallInputSchema = z.union([
  z.strictObject({ salvoId: z.uuid() }),
  z.strictObject({ routerSalvo: z.int().min(1).max(256) }),
]);

/** The destinations the router has locked now: Recall leaves them where they are. */
export function lockedDestinations(
  snapshot: ManagedRouterConnectionSnapshot | undefined,
): ReadonlySet<number> {
  return new Set((snapshot?.destinationLocks ?? []).map(({ destination }) => destination));
}

/**
 * The page's Recall. A Hubble salvo goes as routes, past the router's locked destinations, and
 * what failed comes back route by route; a router's own salvo is the router's own recall.
 */
export async function recallFromPage(input: {
  readonly manager: Pick<
    RouterConnectionManagerContract,
    "queryRouteDestinations" | "routeCrosspoints" | "recallSalvo" | "snapshots"
  >;
  readonly connectionId: string;
  readonly type: RouterConnectionDefinition["type"];
  readonly store: Pick<SalvoStore, "state">;
  readonly value: unknown;
  readonly signal?: AbortSignal | undefined;
}): Promise<SalvoRecallReport> {
  const { manager, connectionId, type, store, signal } = input;
  const wanted = SalvoRecallInputSchema.parse(input.value);
  const snapshot = manager
    .snapshots()
    .find(({ definition }) => definition.connectionId === connectionId);
  if ("routerSalvo" in wanted) {
    const own = routerOwnSalvos(type, snapshot)?.salvos.find(
      ({ number }) => number === wanted.routerSalvo,
    );
    if (own === undefined || manager.recallSalvo === undefined)
      throw new Error("That salvo isn't on this router");
    try {
      await manager.recallSalvo(connectionId, own.number, signal);
      return { failed: [], skipped: [], message: null };
    } catch (error) {
      signal?.throwIfAborted();
      const reason = (error instanceof Error ? error.message : String(error))
        .replace(/^(?:[A-Z][A-Za-z]*)?Error:\s*/u, "")
        .trim();
      return {
        failed: [],
        skipped: [],
        message: `${own.name} wasn't recalled: ${reason || "the router refused it"}`,
      };
    }
  }
  const salvo = findSalvo(store.state().value.salvos, wanted.salvoId);
  if (salvo === undefined) throw new Error("That salvo is gone");
  return sendSalvo(manager, connectionId, salvo, {
    signal,
    skip: lockedDestinations(snapshot),
  });
}

/** Store a Hubble salvo as one of the router's own: its identity, and the router's number. */
export const SalvoStoreInputSchema = z.strictObject({
  salvoId: z.uuid(),
  routerSalvo: z.int().min(1).max(QUARTZ_SALVO_COUNT),
});

/**
 * The page's "Also on router": store a Hubble salvo in the router's own salvo memory, then note
 * where in the salvos document. Runs only on the operator's choice, never on an edit. A refusal
 * throws with the router's reason and leaves the Hubble salvo and its saved note as they were.
 */
export async function storeOnRouter(input: {
  readonly manager: Pick<RouterConnectionManagerContract, "storeSalvo">;
  readonly connectionId: string;
  readonly type: RouterConnectionDefinition["type"];
  readonly store: Pick<SalvoStore, "state" | "edit">;
  readonly value: unknown;
  readonly signal?: AbortSignal | undefined;
}): Promise<SalvoState> {
  const { manager, connectionId, type, store, signal } = input;
  if (routerOwnSalvos(type, undefined)?.keeps !== true || manager.storeSalvo === undefined)
    throw new Error("This router can't keep Hubble's salvos");
  const wanted = SalvoStoreInputSchema.parse(input.value);
  const salvo = findSalvo(store.state().value.salvos, wanted.salvoId);
  if (salvo === undefined) throw new Error("That salvo is gone");
  const crosspoints = salvo.rows.flatMap(({ destination, routes }) =>
    destination === null ? [] : routes.map(({ level, source }) => ({ destination, level, source })),
  );
  if (crosspoints.length === 0) throw new Error(`${salvo.name} has no routes to store`);
  const routes = salvoRoutesKey(salvo);
  try {
    await manager.storeSalvo(connectionId, wanted.routerSalvo, crosspoints, signal);
  } catch (error) {
    signal?.throwIfAborted();
    throw new Error(
      `${salvo.name} wasn't stored as router salvo ${String(wanted.routerSalvo)}: ${reasonOf(error)}`,
    );
  }
  try {
    return await store.edit(
      [{ type: "keep-on-router", salvoId: salvo.id, routerSalvo: wanted.routerSalvo, routes }],
      signal,
    );
  } catch (error) {
    throw new Error(
      `Router salvo ${String(wanted.routerSalvo)} now holds ${salvo.name}, but Hubble couldn't note it: ${reasonOf(error)}`,
    );
  }
}

function reasonOf(error: unknown): string {
  return (
    (error instanceof Error ? error.message : String(error))
      .replace(/^(?:[A-Z][A-Za-z]*)?Error:\s*/u, "")
      .trim() || "the router refused it"
  );
}
