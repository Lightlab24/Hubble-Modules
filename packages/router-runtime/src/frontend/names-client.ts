import { useSyncExternalStore } from "react";
import {
  joinedLines,
  nameFields,
  type RouterNameChange,
  type RouterNameEntry,
  type RouterNameField,
  type RouterNameLayout,
  type RouterNameLists,
} from "../router-names.js";
import { levelNames, type LevelNamesStore } from "./level-names-client.js";
import { callPaged, type PageBridge } from "./page-client.js";

export type NameKind = "source" | "destination";
export type NameField = RouterNameField;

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
  /** Which columns the router keeps: Name and Description, two lines, or one name. */
  readonly layout: RouterNameLayout;
  /** The connection's name, said first on the last line. */
  readonly router: string;
  /** Why the router takes no renames right now, or for good (a Quartz). */
  readonly blocked: string | null;
  /** Typed values the router doesn't have yet, by `stagedKey`. */
  readonly staged: ReadonlyMap<string, string>;
  /**
   * Typed values that can't be sent, with the reason: too long, or empty. The cell keeps what was
   * typed and says why; nothing is counted or sent until it is typed again.
   */
  readonly refused: ReadonlyMap<string, { readonly value: string; readonly reason: string }>;
  /**
   * The last Rename on router that failed: its reason, and the typed values it was sending that
   * the router still doesn't have. Those cells keep their value and say the reason.
   */
  readonly sendFailure: { readonly reason: string; readonly keys: ReadonlySet<string> } | null;
  /** How many sources and destinations have a typed change. */
  readonly changedCount: number;
  readonly sending: boolean;
}

export const stagedKey = (
  kind: NameKind,
  address: number,
  field: NameField,
): string => `${kind}:${String(address)}:${field}`;

function parseKey(key: string): [NameKind, number, NameField] {
  const [kind, address, field] = key.split(":") as [NameKind, string, NameField];
  return [kind, Number(address), field];
}

const EMPTY: RouterNameLists = { sources: [], destinations: [], blocked: null };

function layoutOf(lists: RouterNameLists): RouterNameLayout {
  return lists.layout ?? "name-description";
}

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

/** One field as the router keeps it. */
export function fieldValue(entry: RouterNameEntry, field: NameField): string {
  return entry[field] ?? "";
}

/**
 * The name keys and lists will show once Rename on router has gone: on a KUMO the two lines as
 * typed, joined; elsewhere the typed name.
 */
export function forecastName(
  entry: RouterNameEntry,
  layout: RouterNameLayout,
  kind: NameKind,
  staged: ReadonlyMap<string, string>,
): string {
  const typed = (field: NameField) =>
    staged.get(stagedKey(kind, entry.address, field)) ?? fieldValue(entry, field);
  return layout === "two-lines" ? joinedLines(typed("line1"), typed("line2")) : typed("name");
}

/**
 * Typed values after an edit: one equal to the router's is no change at all, and one the router
 * can't take is held apart with the reason.
 */
export function stageNameEdits(
  lists: RouterNameLists,
  staged: ReadonlyMap<string, string>,
  edits: readonly NameEdit[],
  refused: ReadonlyMap<string, { readonly value: string; readonly reason: string }> = new Map(),
): {
  readonly staged: Map<string, string>;
  readonly refused: Map<string, { readonly value: string; readonly reason: string }>;
} {
  const layout = layoutOf(lists);
  const fields = new Set<NameField>(nameFields(layout));
  const max = lists.maxLength ?? 256;
  const next = new Map(staged);
  const held = new Map(refused);
  for (const { kind, address, field, value } of edits) {
    const row = current(lists, kind, address);
    if (row === undefined || !fields.has(field)) continue;
    const key = stagedKey(kind, address, field);
    const clean = value.replace(/[\u0000-\u001F\u007F\u2028\u2029]+/gu, " ");
    held.delete(key);
    const refuse = (reason: string) => {
      next.delete(key);
      held.set(key, { value: clean, reason });
    };
    if (field === "name" && clean.trim().length === 0) {
      refuse("A name can't be empty");
      continue;
    }
    if (Array.from(layout === "two-lines" ? clean.trim() : clean).length > max) {
      refuse(
        layout === "two-lines"
          ? `A KUMO line is ${String(max)} characters at most`
          : `This router takes ${String(max)} characters at most`,
      );
      continue;
    }
    if (clean === fieldValue(row, field)) next.delete(key);
    else next.set(key, clean);
  }
  // A KUMO name needs words on one line or the other.
  if (layout === "two-lines")
    for (const { kind, address, field } of edits) {
      const row = current(lists, kind, address);
      const key = stagedKey(kind, address, field);
      if (row === undefined || !next.has(key)) continue;
      if (forecastName(row, layout, kind, next) === "") {
        held.set(key, { value: next.get(key) ?? "", reason: "A name needs Line 1 or Line 2" });
        next.delete(key);
      }
    }
  return { staged: next, refused: held };
}

/** One request for every typed change, each row saying the name it had on screen. */
export function nameChanges(
  lists: RouterNameLists,
  staged: ReadonlyMap<string, string>,
): RouterNameChange[] {
  const rows = new Map<string, RouterNameChange>();
  for (const [key, value] of staged) {
    const [kind, address, field] = parseKey(key);
    const row = current(lists, kind, address);
    if (row === undefined) continue;
    const id = `${kind}:${String(address)}`;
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
  const layout = layoutOf(lists);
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
          if (change === undefined) return entry;
          const next: RouterNameEntry = {
            ...entry,
            name: change.name ?? entry.name,
            description: change.description ?? entry.description,
            ...(change.line1 === undefined ? {} : { line1: change.line1.trim() }),
            ...(change.line2 === undefined ? {} : { line2: change.line2.trim() }),
          };
          return layout === "two-lines"
            ? { ...next, name: joinedLines(next.line1 ?? "", next.line2 ?? "") }
            : next;
        });
  };
  return {
    ...lists,
    sources: apply("source", lists.sources),
    destinations: apply("destination", lists.destinations),
  };
}

/**
 * The router's source and destination names, and the changes typed but not sent. Typing
 * changes nothing on the router: Rename on router sends every typed change in one request.
 */
export class NamesModel {
  readonly #bridge: PageBridge;
  readonly #failed: (message: string) => void;
  readonly #levels: LevelNamesStore;
  readonly #listeners = new Set<() => void>();
  #lists: RouterNameLists = EMPTY;
  #loaded = false;
  #failure: string | null = null;
  #staged = new Map<string, string>();
  #refused = new Map<string, { readonly value: string; readonly reason: string }>();
  #sendFailure: { readonly reason: string; readonly keys: ReadonlySet<string> } | null = null;
  #sending = false;
  #revision: number | undefined;
  #loading: Promise<void> | null = null;
  #reloadWanted = false;
  #view: NamesView;

  constructor(
    bridge: PageBridge,
    failed: (message: string) => void,
    levels: LevelNamesStore = levelNames,
  ) {
    this.#bridge = bridge;
    this.#failed = failed;
    this.#levels = levels;
    // Level names are read with the page, so headings, the Levels panel and salvos have them.
    levels.attach(bridge, failed);
    this.#view = this.#build();
  }

  /** Hubble's level names for this router, edited on the Names tab's Levels sheet. */
  get levels(): LevelNamesStore {
    return this.#levels;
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
        const lists = (await callPaged(this.#bridge, "names")) as RouterNameLists;
        // A rename sent meanwhile is read again once it has answered.
        if (!this.#sending) this.#accept(lists);
      } catch (error) {
        this.#failure = message(error);
        if (this.#loaded) this.#failed(`Router names couldn't be read: ${this.#failure}`);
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
   * Hubble's names moved on: a rename from any window, Refresh router names, or a level named in
   * another window. The first number a page hears may already be past what it loaded, so it reads
   * again then too; that read answers from what the module holds.
   */
  follow(revision: number | undefined): void {
    if (revision === undefined || revision === this.#revision) return;
    this.#revision = revision;
    void this.#levels.load();
    if (this.#loaded) void this.load();
  }

  /** Hold typed values. Shows at once; nothing reaches the router. */
  stage(edits: readonly NameEdit[]): void {
    const { staged, refused } = stageNameEdits(this.#lists, this.#staged, edits, this.#refused);
    this.#staged = staged;
    this.#refused = refused;
    // A cell typed again after a failed Rename is a new change: it no longer shows the failure.
    if (this.#sendFailure !== null) {
      const keys = new Set(this.#sendFailure.keys);
      for (const { kind, address, field } of edits) keys.delete(stagedKey(kind, address, field));
      this.#sendFailure = keys.size === 0 ? null : { ...this.#sendFailure, keys };
    }
    this.#publish();
  }

  clear(): void {
    if (this.#staged.size === 0 && this.#refused.size === 0) return;
    this.#staged = new Map();
    this.#refused = new Map();
    this.#sendFailure = null;
    this.#publish();
  }

  /**
   * Send every typed change. A refusal keeps them on screen, each cell saying the router's reason,
   * and the last line says it too. No toast: the reason stays where the names are.
   */
  async send(): Promise<void> {
    if (this.#sending || this.#staged.size === 0 || this.#lists.blocked !== null) return;
    const sent = new Map(this.#staged);
    const changes = nameChanges(this.#lists, sent);
    if (changes.length === 0) return;
    this.#sending = true;
    this.#sendFailure = null;
    this.#publish();
    try {
      await this.#bridge.call("rename-names", JSON.parse(JSON.stringify(changes)));
      this.#lists = applied(this.#lists, changes);
      // Values typed while this was on its way stay held.
      for (const [key, value] of sent)
        if (this.#staged.get(key) === value) this.#staged.delete(key);
    } catch (error) {
      // What the router took before it refused one comes back with the next read; the rest
      // stay typed and marked.
      this.#sendFailure = { reason: message(error), keys: new Set(sent.keys()) };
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
      destinations: Array.isArray(lists?.destinations) ? lists.destinations : [],
      blocked: typeof lists?.blocked === "string" ? lists.blocked : null,
      layout:
        lists?.layout === "two-lines" || lists?.layout === "name"
          ? lists.layout
          : "name-description",
      ...(typeof lists?.maxLength === "number" ? { maxLength: lists.maxLength } : {}),
      router: typeof lists?.router === "string" ? lists.router : "",
    };
    this.#loaded = true;
    this.#failure = null;
    // A typed value the router now has is no longer a change.
    for (const [key, value] of [...this.#staged]) {
      const [kind, address, field] = parseKey(key);
      const row = current(this.#lists, kind, address);
      if (row === undefined || fieldValue(row, field) === value) this.#staged.delete(key);
    }
    if (this.#sendFailure !== null) {
      const keys = new Set([...this.#sendFailure.keys].filter((key) => this.#staged.has(key)));
      this.#sendFailure = keys.size === 0 ? null : { ...this.#sendFailure, keys };
    }
    this.#publish();
  }

  #build(): NamesView {
    const rows = new Set<string>();
    for (const key of this.#staged.keys()) rows.add(key.slice(0, key.lastIndexOf(":")));
    return {
      loaded: this.#loaded,
      failure: this.#failure,
      sources: this.#lists.sources,
      destinations: this.#lists.destinations,
      layout: layoutOf(this.#lists),
      router: this.#lists.router ?? "",
      blocked: this.#lists.blocked,
      staged: new Map(this.#staged),
      refused: new Map(this.#refused),
      sendFailure: this.#sendFailure,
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
