import {
  RouterNamesError,
  type RouterNameEntry,
  type RouterNamesService,
} from "./router-names.js";
import type { SimulatedMultiLevelRouterClient } from "./simulated-multi-level-client.js";

/** Names on a simulated Ultrix: kept while the module runs, like its routes. */
export function simulatedNamesService(
  client: SimulatedMultiLevelRouterClient,
): RouterNamesService {
  const entries = (
    labels: ReturnType<SimulatedMultiLevelRouterClient["nameLists"]>["sources"],
  ): RouterNameEntry[] =>
    labels.map(({ address, label, description }) => ({
      address,
      name: label,
      description: description ?? "",
    }));
  return {
    read() {
      const lists = client.nameLists();
      return Promise.resolve({
        sources: entries(lists.sources),
        destinations: entries(lists.destinations),
        blocked: null,
      });
    },
    async rename(changes, signal) {
      try {
        await client.rename(changes, signal);
      } catch (error) {
        if (signal?.aborted) throw error;
        throw new RouterNamesError(error instanceof Error ? error.message : String(error));
      }
    },
    subscribe: (listener) => client.subscribeNames(listener),
    close() {},
  };
}
