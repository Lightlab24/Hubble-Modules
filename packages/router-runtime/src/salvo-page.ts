import { z } from "zod";
import type {
  ManagedRouterConnectionSnapshot,
  RouterConnectionManagerContract,
} from "./connection-contract.js";
import { sendSalvo, type SalvoRecallReport } from "./salvo-recall.js";
import type { SalvoStore } from "./salvo-store.js";
import { findSalvo } from "./salvos.js";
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
      salvos: Array.from({ length: 32 }, (_, index) => ({
        number: index + 1,
        name: `Salvo ${String(index + 1)}`,
      })),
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
