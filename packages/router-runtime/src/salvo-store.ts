import {
  ModuleDocumentConflictError,
  type createModuleDocumentClient,
  type ModuleDocumentSnapshot,
} from "@hubble/module-sdk";
import {
  applySalvoEdits,
  EMPTY_SALVO_DOCUMENT,
  readSalvoDocument,
  SALVO_DOCUMENT_ID,
  type SalvoDocument,
  type SalvoEdit,
} from "./salvos.js";

type DocumentClient = Pick<
  ReturnType<typeof createModuleDocumentClient>,
  "read" | "write" | "watch"
>;

export interface SalvoState {
  readonly revision: string | null;
  readonly value: SalvoDocument;
}

/**
 * The router's saved salvos, followed as they change. Recall, Button Matrix
 * feedback and every open Router page read this copy; edits are applied one
 * at a time to the newest saved document.
 */
export class SalvoStore {
  readonly #documents: DocumentClient;
  readonly #changed: (state: SalvoState) => void;
  readonly #abort = new AbortController();
  #snapshot: ModuleDocumentSnapshot | null = null;
  #state: SalvoState = { revision: null, value: EMPTY_SALVO_DOCUMENT };
  #tail: Promise<unknown> = Promise.resolve();
  #watch: Promise<void> = Promise.resolve();
  #stopped = false;

  constructor(
    documents: DocumentClient,
    changed: (state: SalvoState) => void = () => {},
  ) {
    this.#documents = documents;
    this.#changed = changed;
  }

  state(): SalvoState {
    return this.#state;
  }

  async start(): Promise<void> {
    await this.#readNow();
    this.#watch = (async () => {
      while (!this.#stopped) {
        try {
          for await (const snapshot of this.#documents.watch(
            SALVO_DOCUMENT_ID,
            this.#abort.signal,
          ))
            this.#accept(snapshot);
        } catch {
          if (this.#stopped) return;
          // A failed watch reads again shortly rather than leaving stale salvos.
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

  /** The salvos as saved now, reading the document if this copy might be behind. */
  async read(signal?: AbortSignal): Promise<SalvoState> {
    return this.#ordered(() => this.#readNow(signal));
  }

  async edit(
    edits: readonly SalvoEdit[],
    signal?: AbortSignal,
  ): Promise<SalvoState> {
    return this.#ordered(async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        signal?.throwIfAborted();
        const snapshot = this.#snapshot ?? (await this.#readSnapshot(signal));
        const next = applySalvoEdits(readSalvoDocument(snapshot.value), edits);
        try {
          const written = await this.#documents.write(
            snapshot,
            JSON.parse(JSON.stringify(next)),
            signal,
          );
          return this.#accept(written);
        } catch (error) {
          if (!(error instanceof ModuleDocumentConflictError) || attempt === 2)
            throw error;
          await this.#readSnapshot(signal);
        }
      }
      throw new Error("Salvos changed; try again");
    });
  }

  #ordered<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.#tail.then(() => {
      if (this.#stopped) throw new Error("Salvos stopped");
      return operation();
    });
    this.#tail = result.catch(() => {});
    return result;
  }

  async #readNow(signal?: AbortSignal): Promise<SalvoState> {
    await this.#readSnapshot(signal);
    return this.#state;
  }

  async #readSnapshot(signal?: AbortSignal): Promise<ModuleDocumentSnapshot> {
    const snapshot = await this.#documents.read(SALVO_DOCUMENT_ID, signal);
    this.#accept(snapshot);
    return snapshot;
  }

  #accept(snapshot: ModuleDocumentSnapshot): SalvoState {
    if (
      this.#snapshot !== null &&
      this.#snapshot.revision === snapshot.revision
    )
      return this.#state;
    this.#snapshot = snapshot;
    this.#state = {
      revision: snapshot.revision,
      value: readSalvoDocument(snapshot.value),
    };
    this.#changed(this.#state);
    return this.#state;
  }
}
