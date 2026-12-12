import {
  RouterNamesError,
  type RouterNameEntry,
  type RouterNamesService,
} from "./router-names.js";

/** Names as a router client holds them in its snapshot. */
export interface NameCatalogClient {
  snapshot(): {
    readonly phase: string;
    readonly sources: readonly { readonly address: number; readonly label: string }[];
    readonly destinations: readonly { readonly address: number; readonly label: string }[];
  };
  refreshNames(): Promise<void>;
}

/**
 * Names Hubble shows and never writes: an Evertz Quartz's, until renaming has been tried on a
 * Quartz (owner, Dec 12 2026). `reason` is what the last line says.
 */
export function readOnlyNamesService(
  client: NameCatalogClient,
  options: { readonly product: string; readonly reason: string },
): RouterNamesService {
  const entries = (
    labels: readonly { readonly address: number; readonly label: string }[],
  ): RouterNameEntry[] =>
    labels.map(({ address, label }) => ({ address, name: label, description: "" }));
  return {
    async read(signal, readOptions) {
      if (readOptions?.refresh === true)
        await client.refreshNames().catch((error: unknown) => {
          signal?.throwIfAborted();
          throw new RouterNamesError(error instanceof Error ? error.message : String(error));
        });
      signal?.throwIfAborted();
      const snapshot = client.snapshot();
      if (snapshot.phase !== "connected" && snapshot.sources.length === 0)
        throw new RouterNamesError(`The ${options.product} is not connected`);
      return {
        sources: entries(snapshot.sources),
        destinations: entries(snapshot.destinations),
        blocked: options.reason,
        layout: "name",
      };
    },
    rename() {
      return Promise.reject(new RouterNamesError(options.reason));
    },
    close() {},
  };
}
