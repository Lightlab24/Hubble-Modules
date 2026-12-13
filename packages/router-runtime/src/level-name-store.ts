import {
  ModuleDocumentConflictError,
  type createModuleDocumentClient,
  type ModuleDocumentSnapshot,
} from "@hubble/module-sdk";
import {
  applyLevelNameEdits,
  EMPTY_LEVEL_NAMES,
  LEVEL_NAMES_DOCUMENT_ID,
  readLevelNames,
  type LevelNameEdit,
  type LevelNamesDocument,
} from "./level-names.js";

type DocumentClient = Pick<
  ReturnType<typeof createModuleDocumentClient>,
  "read" | "write" | "watch"
>;

export interface LevelNamesState {
  readonly revision: string | null;
  readonly value: LevelNamesDocument;
}

/**
 * A router's level names as saved in the workspace, followed as they change so every open page
 * hears of an edit made in another window. Edits are applied one at a time to the newest copy.
 */
export class LevelNameStore {
  readonly #documents: DocumentClient;
  readonly #changed: (state: LevelNamesState) => void;
  readonly #abort = new AbortController();
  #snapshot: ModuleDocumentSnapshot | null = null;
  #state: LevelNamesState = { revision: null, value: EMPTY_LEVEL_NAMES };
  #tail: Promise<unknown> = Promise.resolve();
  #watch: Promise<void> = Promise.resolve();
  #stopped = false;

  constructor(documents: DocumentClient, changed: (state: LevelNamesState) => void = () => {}) {
    this.#documents = documents;
    this.#changed = changed;
  }

  state(): LevelNamesState {
    return this.#state;
  }

  async start(): Promise<void> {
    await this.#readSnapshot().catch(() => {
      // An unreadable copy reads as no names; the watch below tries again.
    });
    this.#watch = (async () => {
      while (!this.#stopped) {
        try {
          for await (const snapshot of this.#documents.watch(
            LEVEL_NAMES_DOCUMENT_ID,
            this.#abort.signal,
          ))
            this.#accept(snapshot);
        } catch {
          if (this.#stopped) return;
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      }
    })();
  }

  async stop(): Promise<void> {
    this.#stopped = true;
    this.#abort.abort();
    await this.#watch.catch(() => {});
    await this.#tail.catch(() => {});
  }

  read(signal?: AbortSignal): Promise<LevelNamesState> {
    return this.#ordered(async () => {
      await this.#readSnapshot(signal);
      return this.#state;
    });
  }

  edit(edits: readonly LevelNameEdit[], signal?: AbortSignal): Promise<LevelNamesState> {
    return this.#ordered(async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        signal?.throwIfAborted();
        const snapshot = this.#snapshot ?? (await this.#readSnapshot(signal));
        const next = applyLevelNameEdits(readLevelNames(snapshot.value), edits);
        try {
          return this.#accept(
            await this.#documents.write(snapshot, JSON.parse(JSON.stringify(next)), signal),
          );
        } catch (error) {
          if (!(error instanceof ModuleDocumentConflictError) || attempt === 2) throw error;
          await this.#readSnapshot(signal);
        }
      }
      throw new Error("Level names changed; try again");
    });
  }

  #ordered<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.#tail.then(() => {
      if (this.#stopped) throw new Error("Level names stopped");
      return operation();
    });
    this.#tail = result.catch(() => {});
    return result;
  }

  async #readSnapshot(signal?: AbortSignal): Promise<ModuleDocumentSnapshot> {
    const snapshot = await this.#documents.read(LEVEL_NAMES_DOCUMENT_ID, signal);
    this.#accept(snapshot);
    return snapshot;
  }

  #accept(snapshot: ModuleDocumentSnapshot): LevelNamesState {
    if (this.#snapshot !== null && this.#snapshot.revision === snapshot.revision)
      return this.#state;
    const first = this.#snapshot === null;
    this.#snapshot = snapshot;
    this.#state = { revision: snapshot.revision, value: readLevelNames(snapshot.value) };
    if (!first) this.#changed(this.#state);
    return this.#state;
  }
}
