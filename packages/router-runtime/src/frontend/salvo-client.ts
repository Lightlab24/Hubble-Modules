import { useSyncExternalStore } from "react";
import {
  applySalvoEdits,
  EMPTY_SALVO_DOCUMENT,
  readSalvoDocument,
  SalvoEditError,
  type SalvoDocument,
  type SalvoEdit,
} from "../salvos.js";
import type { PageBridge } from "./page-client.js";

interface PendingSave {
  readonly edits: readonly SalvoEdit[];
}

export interface SalvoView {
  readonly loaded: boolean;
  readonly document: SalvoDocument;
  /** Edits shown but not saved yet. */
  readonly saving: boolean;
}

/**
 * The page's salvos. An edit shows at once and saves in the background, in
 * order; a refused save is taken back out, with the reason in the page's
 * fading message, and edits made after it stay.
 */
export class SalvoModel {
  readonly #bridge: PageBridge;
  readonly #failed: (message: string) => void;
  readonly #listeners = new Set<() => void>();
  #confirmed: SalvoDocument = EMPTY_SALVO_DOCUMENT;
  #revision: string | null = null;
  #loaded = false;
  #pending: PendingSave[] = [];
  #saving = false;
  #reloadWanted = false;
  #view: SalvoView = {
    loaded: false,
    document: EMPTY_SALVO_DOCUMENT,
    saving: false,
  };

  constructor(bridge: PageBridge, failed: (message: string) => void) {
    this.#bridge = bridge;
    this.#failed = failed;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  view = (): SalvoView => this.#view;

  /** Read the saved salvos. Safe to call often: it waits for saves first. */
  async load(): Promise<void> {
    if (this.#saving || this.#pending.length > 0) {
      this.#reloadWanted = true;
      return;
    }
    try {
      const state = await this.#bridge.call("salvos");
      // A save that started meanwhile answers with newer salvos.
      if (this.#saving || this.#pending.length > 0) {
        this.#reloadWanted = true;
        return;
      }
      this.#accept(state);
    } catch (error) {
      this.#failed(`Salvos couldn't be read: ${message(error)}`);
    }
  }

  /** Another window or Hubble itself changed the saved salvos. */
  follow(revision: string | null | undefined): void {
    if (revision === undefined || revision === this.#revision) return;
    void this.load();
  }

  /**
   * Show these edits now and save them. False, with the reason shown, when
   * they can't apply to what is on screen.
   */
  edit(edits: readonly SalvoEdit[]): boolean {
    try {
      applySalvoEdits(this.#view.document, edits);
    } catch (error) {
      this.#failed(
        error instanceof SalvoEditError ? error.message : message(error),
      );
      return false;
    }
    this.#pending.push({ edits });
    this.#publish();
    void this.#drain();
    return true;
  }

  async recall(salvoId: string): Promise<void> {
    try {
      await this.#bridge.call("recall-salvo", { salvoId });
    } catch (error) {
      this.#failed(message(error));
    }
  }

  async #drain(): Promise<void> {
    if (this.#saving) return;
    this.#saving = true;
    try {
      while (this.#pending.length > 0) {
        const next = this.#pending[0]!;
        try {
          const state = await this.#bridge.call(
            "edit-salvos",
            JSON.parse(JSON.stringify(next.edits)),
          );
          this.#pending.shift();
          this.#accept(state);
        } catch (error) {
          this.#pending.shift();
          this.#failed(`Salvo change wasn't saved: ${message(error)}`);
          this.#reloadWanted = true;
          this.#publish();
        }
      }
    } finally {
      this.#saving = false;
      this.#publish();
    }
    if (this.#reloadWanted) {
      this.#reloadWanted = false;
      void this.load();
    }
  }

  #accept(state: unknown): void {
    const value =
      state && typeof state === "object" && !Array.isArray(state)
        ? (state as { revision?: unknown; value?: unknown })
        : {};
    this.#confirmed = readSalvoDocument(value.value);
    this.#revision = typeof value.revision === "string" ? value.revision : null;
    this.#loaded = true;
    this.#publish();
  }

  #publish(): void {
    let document = this.#confirmed;
    for (const { edits } of this.#pending) {
      try {
        document = applySalvoEdits(document, edits);
      } catch {
        // Saved salvos moved on under this edit; its save will say why.
      }
    }
    this.#view = {
      loaded: this.#loaded,
      document,
      saving: this.#saving || this.#pending.length > 0,
    };
    for (const listener of this.#listeners) listener();
  }
}

export function useSalvos(model: SalvoModel): SalvoView {
  return useSyncExternalStore(model.subscribe, model.view, model.view);
}

function message(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  // Bridge errors arrive wrapped; keep the module's own words.
  return text.replace(/^Error:\s*/u, "");
}
