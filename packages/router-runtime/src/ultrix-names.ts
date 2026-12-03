import {
  UltrixDatabaseClient,
  UltrixDatabaseError,
  databaseModeRefusal,
  type UltrixNameKind,
  type UltrixNameRow,
  type UltrixNameSave,
} from "@hubble/protocol-ultrix-ogp";
import {
  RouterNamesError,
  type RouterNameChange,
  type RouterNameEntry,
  type RouterNamesService,
} from "./router-names.js";

const KINDS = ["source", "destination"] as const;
const TABLES: Readonly<Record<string, UltrixNameKind>> = {
  sources: "source",
  destinations: "destination",
};
/** Tables that decide whether the router takes renames at all. */
const MODE_TABLES = new Set(["database", "dbmode"]);

type Rows = Record<UltrixNameKind, Map<number, UltrixNameRow>>;

/** Hubble counts sources and destinations from 1; the router's panel numbers start at 0. */
const entries = (rows: ReadonlyMap<number, UltrixNameRow>): RouterNameEntry[] =>
  [...rows.values()]
    .map(({ uiId, name, description }) => ({ address: uiId + 1, name, description }))
    .sort((left, right) => left.address - right.address);

const words = (error: unknown): Error =>
  error instanceof UltrixDatabaseError ? new RouterNamesError(error.message) : (error as Error);

/**
 * Names on a real Ultrix, through the web interface its own Database screen uses.
 *
 * A whole source list takes seconds on a large router (4.5 s for 1,345 sources), so the lists
 * are read once and then kept right from the router's change notices, a row at a time, as its
 * own page does. A list is read again only after the notice channel dropped or rows were added
 * or removed. A rename reads just the rows it changes, so it takes a fraction of a second.
 */
export function ultrixNamesService(client: UltrixDatabaseClient): RouterNamesService {
  const listeners = new Set<() => void>();
  let rows: Rows | null = null;
  /** Rows may have changed without this service hearing of it. */
  let stale = true;
  let reading: Promise<Rows> | null = null;
  let stopWatching: (() => void)[] = [];
  let prefetch: ReturnType<typeof setTimeout> | null = null;
  let closed = false;

  const announce = () => {
    for (const listener of [...listeners]) listener();
  };

  const lists = (signal?: AbortSignal): Promise<Rows> => {
    if (rows !== null && !stale && client.watching) return Promise.resolve(rows);
    if (reading !== null) return reading;
    // Notices that arrive during the read are newer than what it returns.
    const watchingAtStart = client.watching;
    stale = false;
    const current = (async () => {
      try {
        const [source, destination] = await Promise.all(
          KINDS.map((kind) => client.names(kind, signal)),
        );
        const next: Rows = {
          source: new Map(source!.map((row) => [row.id, row])),
          destination: new Map(destination!.map((row) => [row.id, row])),
        };
        rows = next;
        if (!watchingAtStart) stale = true;
        return next;
      } catch (error) {
        stale = true;
        throw error;
      } finally {
        reading = null;
      }
    })();
    reading = current;
    return current;
  };

  const watch = () => {
    if (stopWatching.length > 0 || closed) return;
    stopWatching = [
      client.onWatching((open) => {
        // Anything may have changed while the channel was away.
        if (!open) stale = true;
      }),
      client.subscribe(({ table, rowIds, operation }) => {
        const kind = TABLES[table];
        if (kind === undefined) {
          if (MODE_TABLES.has(table)) announce();
          return;
        }
        const held = rows;
        if (operation !== "update" || held === null || rowIds.length === 0 || reading !== null) {
          stale = true;
          announce();
          return;
        }
        void client.rowsByIds(kind, rowIds).then(
          (changed) => {
            if (rows === held) for (const row of changed) held[kind].set(row.id, row);
            announce();
          },
          () => {
            stale = true;
            announce();
          },
        );
      }),
    ];
  };

  return {
    async read(signal) {
      watch();
      try {
        const [database, held] = await Promise.all([client.database(signal), lists(signal)]);
        return {
          sources: entries(held.source),
          destinations: entries(held.destination),
          blocked: database.mode === "auto-save" ? null : databaseModeRefusal(database.mode),
        };
      } catch (error) {
        throw words(error);
      }
    },
    async rename(changes, signal) {
      watch();
      try {
        const database = await client.database(signal);
        if (database.mode !== "auto-save")
          throw new UltrixDatabaseError(databaseModeRefusal(database.mode));
        const held = await lists(signal);
        const saves: [UltrixNameKind, UltrixNameSave[]][] = [];
        for (const kind of KINDS) {
          const mine = changes.filter((change: RouterNameChange) => change.kind === kind);
          if (mine.length === 0) continue;
          const byNumber = new Map([...held[kind].values()].map((row) => [row.uiId + 1, row]));
          const label = (address: number) =>
            `${kind === "source" ? "Source" : "Destination"} ${String(address)}`;
          const ids = mine.map(({ address }) => {
            const row = byNumber.get(address);
            if (row === undefined)
              throw new UltrixDatabaseError(`The router no longer has ${label(address)}`);
            return row.id;
          });
          // What the router has for these rows this instant, not what was read earlier.
          const now = new Map(
            (await client.rowsByIds(kind, ids, signal)).map((row) => [row.id, row]),
          );
          saves.push([
            kind,
            mine.map((change, index) => {
              const row = now.get(ids[index]!);
              if (row === undefined || row.uiId + 1 !== change.address) {
                stale = true;
                throw new UltrixDatabaseError(
                  `The router no longer has ${label(change.address)} where it was; try again`,
                );
              }
              if (row.name !== change.expectedName)
                throw new UltrixDatabaseError(
                  `${label(change.address)} is now called ${row.name} on the router`,
                );
              return {
                row,
                name: change.name ?? row.name,
                description: change.description ?? row.description,
              };
            }),
          ]);
        }
        // Every row is checked before the first one is sent.
        for (const [kind, list] of saves) {
          await client.save(kind, list, signal);
          for (const { row, name, description } of list)
            held[kind].set(row.id, { ...row, name, description });
        }
      } catch (error) {
        throw words(error);
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      watch();
      // The first open of Names then shows at once instead of after the list read.
      prefetch ??= setTimeout(() => {
        void lists().catch(() => {
          // The page says why when it asks.
        });
      }, 2000);
      return () => {
        listeners.delete(listener);
      };
    },
    close() {
      closed = true;
      if (prefetch !== null) clearTimeout(prefetch);
      for (const stop of stopWatching) stop();
      stopWatching = [];
      listeners.clear();
      client.close();
    },
  };
}
