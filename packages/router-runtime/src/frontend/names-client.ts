import { useSyncExternalStore } from "react";
import type {
  RouterNameChange,
  RouterNameEntry,
  RouterNameLists,
} from "../router-names.js";
import { callPaged, type PageBridge } from "./page-client.js";

export type NameKind = "source" | "destination";
export type NameField = "name" | "description";

export interface NameEdit {
  readonly kind: NameKind;
  readonly address: number;
  readonly field: NameField;
  readonly value: string;
}

export interface NamesView {
  readonly loaded: boolean;
  /** Why the names couldn't be read; the page offers to try again. */
  readonly failure: string | null;
  readonly sources: readonly RouterNameEntry[];
  readonly destinations: readonly RouterNameEntry[];
  /** Why the router takes no renames right now. */
  readonly blocked: string | null;
  /** Typed values the router doesn't have yet, by `stagedKey`. */
  readonly staged: ReadonlyMap<string, string>;
  /** How many sources and destinations have a typed change. */
  readonly changedCount: number;
  readonly sending: boolean;
}

export const stagedKey = (
  kind: NameKind,
  address: number,
  field: NameField,
): string => `${kind}:${String(address)}:${field}`;

const EMPTY: RouterNameLists = { sources: [], destinations: [], blocked: null };

/** What the router has for one cell. */
function current(
  lists: RouterNameLists,
  kind: NameKind,
  address: number,
): RouterNameEntry | undefined {
  // Lists are in address order and nearly always complete, so the row is usually at its number.
  const list = kind === "source" ? lists.sources : lists.destinations;
  const guess = list[address - 1];
  return guess?.address === address
    ? guess
    : list.find((entry) => entry.address === address);
}

/** Typed values after an edit: one equal to the router's is no change at all. */
export function stageNameEdits(
  lists: RouterNameLists,
  staged: ReadonlyMap<string, string>,
  edits: readonly NameEdit[],
): { readonly staged: Map<string, string>; readonly refused: string | null } {
  const next = new Map(staged);
  let refused: string | null = null;
  for (const { kind, address, field, value } of edits) {
    const row = current(lists, kind, address);
    if (row === undefined) continue;
    const clean = value.replace(/[\u0000-\u001F\u007F\u2028\u2029]+/gu, " ");
    if (field === "name" && clean.trim().length === 0) {
      refused = "A name can't be empty";
      continue;
    }
    if (Array.from(clean).length > 256) {
      refused = "That is longer than 256 characters";
      continue;
    }
    const key = stagedKey(kind, address, field);
    if (clean === row[field]) next.delete(key);
    else next.set(key, clean);
  }
  return { staged: next, refused };
}

/** One request for every typed change, each row saying the name it had on screen. */
export function nameChanges(
  lists: RouterNameLists,
  staged: ReadonlyMap<string, string>,
): RouterNameChange[] {
  const rows = new Map<string, RouterNameChange>();
  for (const [key, value] of staged) {
    const [kind, address, field] = key.split(":") as [
      NameKind,
      string,
      NameField,
    ];
    const row = current(lists, kind, Number(address));
    if (row === undefined) continue;
    const id = `${kind}:${address}`;
    rows.set(id, {
      ...(rows.get(id) ?? {
        kind,
        address: row.address,
        expectedName: row.name,
      }),
      [field]: value,
    });
  }
  return [...rows.values()];
}

/** The lists as they will read once the router has taken `changes`. */
function applied(
  lists: RouterNameLists,
  changes: readonly RouterNameChange[],
): RouterNameLists {
  const apply = (kind: NameKind, list: readonly RouterNameEntry[]) => {
    const mine = new Map(
      changes
        .filter((change) => change.kind === kind)
        .map((change) => [change.address, change]),
    );
    return mine.size === 0
      ? list
      : list.map((entry) => {
          const change = mine.get(entry.address);
          return change === undefined
            ? entry
            : {
                address: entry.address,
                name: change.name ?? entry.name,
                description: change.description ?? entry.description,
              };
        });
  };
  return {
    sources: apply("source", lists.sources),
    destinations: apply("destination", lists.destinations),
    blocked: lists.blocked,
  };
}

/**
 * The router's source and destination names, and the changes typed but not sent. Typing
 * changes nothing on the router: Rename sends every typed change in one request.
 */
export class NamesModel {
  readonly #bridge: PageBridge;
  readonly #failed: (message: string) => void;
  readonly #listeners = new Set<() => void>();
  #lists: RouterNameLists = EMPTY;
  #loaded = false;
  #failure: string | null = null;
  #staged = new Map<string, string>();
  #sending = false;
  #revision: number | undefined;
  #loading: Promise<void> | null = null;
  #reloadWanted = false;
  #view: NamesView;

  constructor(bridge: PageBridge, failed: (message: string) => void) {
    this.#bridge = bridge;
    this.#failed = failed;
    this.#view = this.#build();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  view = (): NamesView => this.#view;

  /** Read the router's names. Safe to call often: calls made meanwhile share one read. */
  load(): Promise<void> {
    if (this.#loading !== null || this.#sending) {
      this.#reloadWanted = true;
      return this.#loading ?? Promise.resolve();
    }
    const loading = (async () => {
      try {
        const lists = (await callPaged(
          this.#bridge,
          "names",
        )) as RouterNameLists;
        // A rename sent meanwhile is read again once it has answered.
        if (!this.#sending) this.#accept(lists);
      } catch (error) {
        this.#failure = message(error);
        if (this.#loaded)
          this.#failed(`Router names couldn't be read: ${this.#failure}`);
        this.#publish();
      } finally {
        this.#loading = null;
        if (this.#reloadWanted && !this.#sending) {
          this.#reloadWanted = false;
          void this.load();
        }
      }
    })();
    this.#loading = loading;
    return loading;
  }

  /**
   * Hubble's names moved on: a rename from any window, or Refresh router names. The first
   * number a page hears may already be past what it loaded, so it reads again then too; that
   * read answers from what the module holds.
   */
  follow(revision: number | undefined): void {
    if (revision === undefined || revision === this.#revision) return;
    this.#revision = revision;
    if (this.#loaded) void this.load();
  }

  /** Hold typed values. Shows at once; nothing reaches the router. */
  stage(edits: readonly NameEdit[]): void {
    const { staged, refused } = stageNameEdits(
      this.#lists,
      this.#staged,
      edits,
    );
    this.#staged = staged;
    if (refused !== null) this.#failed(refused);
    this.#publish();
  }

  clear(): void {
    if (this.#staged.size === 0) return;
    this.#staged = new Map();
    this.#publish();
  }

  /** Send every typed change. A refusal keeps them all on screen, with the router's reason. */
  async send(): Promise<void> {
    if (this.#sending || this.#staged.size === 0) return;
    const sent = new Map(this.#staged);
    const changes = nameChanges(this.#lists, sent);
    if (changes.length === 0) return;
    this.#sending = true;
    this.#publish();
    try {
      await this.#bridge.call(
        "rename-names",
        JSON.parse(JSON.stringify(changes)),
      );
      this.#lists = applied(this.#lists, changes);
      // Values typed while this was on its way stay held.
      for (const [key, value] of sent)
        if (this.#staged.get(key) === value) this.#staged.delete(key);
    } catch (error) {
      this.#failed(`Not renamed: ${message(error)}`);
    } finally {
      this.#sending = false;
      this.#reloadWanted = false;
      this.#publish();
      void this.load();
    }
  }

  #accept(lists: RouterNameLists): void {
    this.#lists = {
      sources: Array.isArray(lists?.sources) ? lists.sources : [],
      destinations: Array.isArray(lists?.destinations)
        ? lists.destinations
        : [],
      blocked: typeof lists?.blocked === "string" ? lists.blocked : null,
    };
    this.#loaded = true;
    this.#failure = null;
    // A typed value the router now has is no longer a change.
    for (const [key, value] of [...this.#staged]) {
      const [kind, address, field] = key.split(":") as [
        NameKind,
        string,
        NameField,
      ];
      const row = current(this.#lists, kind, Number(address));
      if (row === undefined || row[field] === value) this.#staged.delete(key);
    }
    this.#publish();
  }

  #build(): NamesView {
    const rows = new Set<string>();
    for (const key of this.#staged.keys())
      rows.add(key.slice(0, key.lastIndexOf(":")));
    return {
      loaded: this.#loaded,
      failure: this.#failure,
      sources: this.#lists.sources,
      destinations: this.#lists.destinations,
      blocked: this.#lists.blocked,
      staged: new Map(this.#staged),
      changedCount: rows.size,
      sending: this.#sending,
    };
  }

  #publish(): void {
    this.#view = this.#build();
    for (const listener of this.#listeners) listener();
  }
}

export function useNames(model: NamesModel): NamesView {
  return useSyncExternalStore(model.subscribe, model.view, model.view);
}

function message(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  // Bridge errors arrive wrapped; keep the module's own words.
  return text.replace(/^Error:\s*/u, "");
}
