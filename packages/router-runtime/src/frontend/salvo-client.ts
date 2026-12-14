import { useSyncExternalStore } from "react";
import {
  applySalvoEdits,
  EMPTY_SALVO_DOCUMENT,
  readSalvoDocument,
  SalvoEditError,
  type SalvoDocument,
  type SalvoEdit,
} from "../salvos.js";
import type { SalvoRecallFailure } from "../salvo-recall.js";
import type { RouterOwnSalvos } from "../salvo-page.js";
import type { PageBridge } from "./page-client.js";

interface PendingSave {
  readonly edits: readonly SalvoEdit[];
}

export interface SalvoView {
  readonly loaded: boolean;
  readonly document: SalvoDocument;
  /** Edits shown but not saved yet. */
  readonly saving: boolean;
  /** The salvos the router keeps itself (recall only), or null where it keeps none. */
  readonly router: RouterOwnSalvos | null;
}

/**
 * What an edit came to. Not applied and `refused` is the reason the value was not taken, for the
 * page to show where it was typed; null there means a failure the model has already raised.
 */
export type SalvoEditOutcome =
  | { readonly applied: true }
  | { readonly applied: false; readonly refused: string | null };

/** What one Recall did, for the page to show in the routes' cells and over its last line. */
export type SalvoRecallOutcome =
  | {
      readonly kind: "report";
      readonly failed: readonly SalvoRecallFailure[];
      readonly skipped: readonly number[];
      readonly message: string | null;
    }
  /** The call itself failed: nothing is known to have gone. */
  | { readonly kind: "error"; readonly reason: string };

/** Recall one of Hubble's salvos, or one the router keeps by its number. */
export type SalvoRecallTarget =
  | { readonly salvoId: string }
  | { readonly routerSalvo: number };

/**
 * The page's salvos. An edit shows at once and saves in the background, in
 * order; a save that fails is taken back out, with the reason in Hubble's failure
 * card, and edits made after it stay. An edit the page itself won't take is not a
 * failure: `apply` gives its reason back, for where the value was typed.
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
  #router: RouterOwnSalvos | null = null;
  #idle: (() => void)[] = [];
  #view: SalvoView = {
    loaded: false,
    document: EMPTY_SALVO_DOCUMENT,
    saving: false,
    router: null,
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
   * Show these edits now and save them, or say why they can't apply to what is on screen.
   *
   * A refused value (a name another salvo has, a destination already in the salvo, one more than
   * a limit holds) raises no toast: its reason comes back for the page to show where the value
   * was typed. A salvo or row deleted meanwhile, or bookkeeping gone wrong, is a failure the
   * operator could not otherwise see, so those raise the failure card here.
   */
  apply(edits: readonly SalvoEdit[]): SalvoEditOutcome {
    try {
      applySalvoEdits(this.#view.document, edits);
    } catch (error) {
      if (error instanceof SalvoEditError && error.kind === "refused")
        return { applied: false, refused: error.message };
      if (error instanceof SalvoEditError && error.kind === "gone")
        this.#failed(error.message);
      else if (error instanceof SalvoEditError)
        this.#failed(`${this.#faultSubject(edits)}: Try again.`);
      else this.#failed(`Salvo wasn't changed: ${message(error)}`);
      return { applied: false, refused: null };
    }
    this.#pending.push({ edits });
    this.#publish();
    void this.#drain();
    return { applied: true };
  }

  /** Whether the edits applied. A refusal's reason is `apply`'s to give; this drops it. */
  edit(edits: readonly SalvoEdit[]): boolean {
    return this.apply(edits).applied;
  }

  /** What the page was doing when its own bookkeeping failed, in the operator's words. */
  #faultSubject(edits: readonly SalvoEdit[]): string {
    const edit = edits.find((item) => "salvoId" in item);
    const name =
      edit !== undefined && "salvoId" in edit
        ? this.#view.document.salvos.find(({ id }) => id === edit.salvoId)?.name
        : undefined;
    return name === undefined ? "Salvo wasn't changed" : `Rows weren't added to ${name}`;
  }

  /**
   * Recall sends the salvo as saved, so it waits for edits on their way first. A refusal is not
   * raised as a toast: it comes back for the page to show in the cells (the owner's rule for a
   * failed Take).
   */
  async recall(target: SalvoRecallTarget): Promise<SalvoRecallOutcome> {
    await this.#saved();
    try {
      const value = (await this.#bridge.call(
        "recall-salvo",
        JSON.parse(JSON.stringify(target)),
      )) as {
        failed?: SalvoRecallFailure[];
        skipped?: number[];
        message?: string | null;
      } | null;
      return {
        kind: "report",
        failed: Array.isArray(value?.failed) ? value.failed : [],
        skipped: Array.isArray(value?.skipped) ? value.skipped : [],
        message: typeof value?.message === "string" ? value.message : null,
      };
    } catch (error) {
      return { kind: "error", reason: message(error) };
    }
  }

  /**
   * "Also on router": store a Hubble salvo as one of the router's own. It waits for edits on
   * their way, so the router gets the salvo as saved. Null when it was stored and noted; else
   * the reason, for the page to say once. The Hubble salvo is never changed by a refusal.
   */
  async store(salvoId: string, routerSalvo: number): Promise<string | null> {
    await this.#saved();
    try {
      this.#accept(await this.#bridge.call("store-salvo", { salvoId, routerSalvo }));
      return null;
    } catch (error) {
      // Hubble may have noted it before the reason (a store that went but couldn't be noted).
      void this.load();
      return message(error);
    }
  }

  /** Resolves once no edit waits to be saved. */
  #saved(): Promise<void> {
    if (!this.#saving && this.#pending.length === 0) return Promise.resolve();
    return new Promise((resolve) => this.#idle.push(resolve));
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
          // Edits made on top of the refused one (a rename of a salvo whose add was refused) go
          // with it; edits that still apply stay and save in turn.
          this.#pending = this.#stillApplying(this.#pending);
          this.#reloadWanted = true;
          this.#publish();
        }
      }
    } finally {
      this.#saving = false;
      this.#publish();
      for (const resolve of this.#idle.splice(0)) resolve();
    }
    if (this.#reloadWanted) {
      this.#reloadWanted = false;
      void this.load();
    }
  }

  #stillApplying(pending: readonly PendingSave[]): PendingSave[] {
    let document = this.#confirmed;
    const kept: PendingSave[] = [];
    for (const save of pending) {
      try {
        document = applySalvoEdits(document, save.edits);
        kept.push(save);
      } catch {
        // Depended on what was refused.
      }
    }
    return kept;
  }

  #accept(state: unknown): void {
    const value =
      state && typeof state === "object" && !Array.isArray(state)
        ? (state as { revision?: unknown; value?: unknown; router?: unknown })
        : {};
    this.#confirmed = readSalvoDocument(value.value);
    // An edit's answer has no router list; the last read's stays.
    if ("router" in value) this.#router = readRouterOwnSalvos(value.router);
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
      router: this.#router,
    };
    for (const listener of this.#listeners) listener();
  }
}

export function useSalvos(model: SalvoModel): SalvoView {
  return useSyncExternalStore(model.subscribe, model.view, model.view);
}

function readRouterOwnSalvos(value: unknown): RouterOwnSalvos | null {
  if (value === null || typeof value !== "object") return null;
  const { label, salvos, keeps } = value as { label?: unknown; salvos?: unknown; keeps?: unknown };
  if (typeof label !== "string" || !Array.isArray(salvos)) return null;
  return {
    label,
    ...(keeps === true ? { keeps: true as const } : {}),
    salvos: salvos.flatMap((item: unknown) => {
      const { number, name } = (item ?? {}) as { number?: unknown; name?: unknown };
      return typeof number === "number" && typeof name === "string" ? [{ number, name }] : [];
    }),
  };
}

function message(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  // Bridge errors arrive wrapped; keep the module's own words.
  return text.replace(/^Error:\s*/u, "");
}
