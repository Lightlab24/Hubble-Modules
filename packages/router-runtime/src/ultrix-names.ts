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
 * are read once, in the background, and held. They are read again only when the operator
 * presses Refresh router names. A rename made elsewhere therefore shows after a refresh; it
 * can never be overwritten unseen, because a rename first reads the rows it changes (a
 * fraction of a second) and refuses when one no longer has the name that was on screen.
 */
export function ultrixNamesService(client: UltrixDatabaseClient): RouterNamesService {
  let rows: Rows | null = null;
  let reading: Promise<Rows> | null = null;
  let closed = false;

  const readLists = (signal?: AbortSignal): Promise<Rows> => {
    if (reading !== null) return reading;
    const current = (async () => {
      try {
        const [source, destination] = await Promise.all(
          KINDS.map((kind) => client.names(kind, signal)),
        );
        const next: Rows = {
          source: new Map(source!.map((row) => [row.id, row])),
          destination: new Map(destination!.map((row) => [row.id, row])),
        };
        if (!closed) rows = next;
        return next;
      } finally {
        reading = null;
      }
    })();
    reading = current;
    return current;
  };
  const lists = (signal?: AbortSignal): Promise<Rows> =>
    rows !== null ? Promise.resolve(rows) : readLists(signal);

  return {
    async read(signal, options) {
      try {
        const [database, held] = await Promise.all([
          client.database(signal),
          options?.refresh === true ? readLists(signal) : lists(signal),
        ]);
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
              throw new UltrixDatabaseError(
                `The router has no ${label(address)} in the names Hubble holds; refresh router names`,
              );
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
              if (row === undefined || row.uiId + 1 !== change.address)
                throw new UltrixDatabaseError(
                  `${label(change.address)} has moved on the router; refresh router names`,
                );
              // Keep what the router has now, so the page shows it beside what was typed.
              held[kind].set(row.id, row);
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
    prepare() {
      void lists().catch(() => {
        // The page says why when it asks.
      });
    },
    close() {
      closed = true;
      rows = null;
    },
  };
}
