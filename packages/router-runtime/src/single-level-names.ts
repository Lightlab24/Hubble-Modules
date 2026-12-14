import {
  RouterNamesError,
  joinedLines,
  nameFields,
  type RouterNameChange,
  type RouterNameEntry,
  type RouterNameLayout,
  type RouterNameLists,
  type RouterNamesService,
} from "./router-names.js";

/**
 * A KUMO or Videohub client, real or simulated, that can say and change the names the router
 * keeps. Each takes renames one at a time: a failure part way leaves the ones before it.
 */
export interface SingleLevelNamesClient {
  /** The names as the router keeps them, or null while it is not connected. */
  nameEntries(): {
    readonly sources: readonly RouterNameEntry[];
    readonly destinations: readonly RouterNameEntry[];
  } | null;
  /**
   * Writes each change and reads it back from the router; the client then publishes the new names
   * to keys and lists itself. Throws with the router's reason at the first one it refuses.
   */
  writeNames(changes: readonly RouterNameChange[], signal?: AbortSignal): Promise<void>;
  refreshNames(): Promise<void>;
}

export function isSingleLevelNamesClient(value: unknown): value is SingleLevelNamesClient {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Partial<SingleLevelNamesClient>).nameEntries === "function" &&
    typeof (value as Partial<SingleLevelNamesClient>).writeNames === "function"
  );
}

export interface SingleLevelNamesOptions {
  readonly layout: Extract<RouterNameLayout, "two-lines" | "name">;
  /** The most characters one field holds: a KUMO line 8, a Videohub label 128. */
  readonly maxLength: number;
  /** "AJA KUMO", "Videohub": the router's kind in a reason. */
  readonly product: string;
}

/** Names on a KUMO or a Videohub, read from what the client holds and written through it. */
export function singleLevelNamesService(
  client: SingleLevelNamesClient,
  options: SingleLevelNamesOptions,
): RouterNamesService & { readonly publishesRenames: true } {
  const lists = (): RouterNameLists => {
    const entries = client.nameEntries();
    if (entries === null)
      throw new RouterNamesError(`The ${options.product} is not connected`);
    return {
      sources: entries.sources,
      destinations: entries.destinations,
      blocked: null,
      layout: options.layout,
      maxLength: options.maxLength,
    };
  };
  return {
    // Keys and lists take the new names from the client as each is confirmed.
    publishesRenames: true,
    async read(signal, readOptions) {
      if (readOptions?.refresh === true) {
        await client.refreshNames().catch((error: unknown) => {
          signal?.throwIfAborted();
          throw new RouterNamesError(reason(error));
        });
      }
      signal?.throwIfAborted();
      return lists();
    },
    async rename(changes, signal) {
      const now = lists();
      // Every row is checked before the first write, so a stale screen changes nothing.
      for (const change of changes) {
        const list = change.kind === "source" ? now.sources : now.destinations;
        const row = list.find((entry) => entry.address === change.address);
        const label = `${change.kind === "source" ? "Source" : "Destination"} ${String(change.address)}`;
        if (row === undefined)
          throw new RouterNamesError(
            `The ${options.product} has no ${label} in the names Hubble holds; refresh router names`,
          );
        if (row.name !== change.expectedName)
          throw new RouterNamesError(`${label} has moved on the router; refresh router names`);
        const refused = fieldProblem(change, row, options);
        if (refused !== null) throw new RouterNamesError(`${label}: ${refused}`);
      }
      try {
        await client.writeNames(changes, signal);
      } catch (error) {
        if (signal?.aborted) throw error;
        throw new RouterNamesError(reason(error));
      }
    },
    close() {},
  };
}

/** What this router can't take in one change, or null. */
function fieldProblem(
  change: RouterNameChange,
  row: RouterNameEntry,
  options: SingleLevelNamesOptions,
): string | null {
  const allowed = new Set<string>(nameFields(options.layout));
  for (const field of ["name", "description", "line1", "line2"] as const) {
    const value = change[field];
    if (value === undefined) continue;
    if (!allowed.has(field)) return `the ${options.product} keeps no ${field}`;
    if (Array.from(value).length > options.maxLength)
      return `the ${options.product} takes ${String(options.maxLength)} characters at most`;
  }
  if (options.layout === "two-lines") {
    const line1 = change.line1 ?? row.line1 ?? "";
    const line2 = change.line2 ?? row.line2 ?? "";
    if (joinedLines(line1, line2).length === 0) return "a name needs Line 1 or Line 2";
  }
  return null;
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
