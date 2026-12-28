import { useSyncExternalStore } from "react";
import {
  levelLabel,
  levelNameProblem,
  type LevelNameEdit,
  type LevelNameEntry,
  type LevelNameForm,
} from "../level-names.js";
import type { PageBridge } from "./page-client.js";

export type { LevelNameEdit, LevelNameForm } from "../level-names.js";

export interface LevelNamesView {
  readonly loaded: boolean;
  /** How many levels the router has; 1 means there is nothing to name. */
  readonly count: number;
  /** Each level's name and short name as they read now, typed edits included. Only named levels. */
  readonly names: ReadonlyMap<number, Pick<LevelNameEntry, "name" | "short">>;
  /** Cells whose edit is still on its way to the workspace, by `levelKey`. */
  readonly saving: ReadonlySet<string>;
  /**
   * Typed values that can't be a level's name, by `levelKey`, each with why. They are not saved
   * and stay in their cells until typed again: red, with the reason, and no toast.
   */
  readonly refused: ReadonlyMap<string, { readonly value: string; readonly reason: string }>;
}

export const levelKey = (level: number, field: LevelNameForm): string =>
  `${String(level)}:${field}`;

interface Pending {
  readonly value: string;
  readonly sequence: number;
}

/**
 * Hubble's level names for the router this page shows, saved in the workspace. An edit shows at
 * once and is saved behind, in order; a later edit is never undone by an earlier save's answer. A
 * save that fails takes back only its own edit and says why in Hubble's failure card. A value that
 * can't be a name is not a failure: it stays in its cell with its reason (`refused`).
 */
export class LevelNamesStore {
  readonly #listeners = new Set<() => void>();
  #bridge: PageBridge | null = null;
  #failed: (message: string) => void = () => {};
  #saved = new Map<number, Pick<LevelNameEntry, "name" | "short">>();
  #count = 1;
  #loaded = false;
  #pending = new Map<string, Pending>();
  #refused = new Map<string, { readonly value: string; readonly reason: string }>();
  #sequence = 0;
  #tail: Promise<unknown> = Promise.resolve();
  #loading: Promise<void> | null = null;
  /** Moves on with each saved answer: a read begun before it may be older, and is dropped. */
  #generation = 0;
  #view: LevelNamesView = this.#build();

  /** Give the store its page. The first page to attach reads the names. */
  attach(bridge: PageBridge, failed: (message: string) => void): void {
    const first = this.#bridge !== bridge;
    this.#bridge = bridge;
    this.#failed = failed;
    if (first) void this.load();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  view = (): LevelNamesView => this.#view;

  /** How `level` reads: its name, or `L3` and `Level 3` until it has one. */
  label(level: number, form: LevelNameForm = "name"): string {
    return levelLabel(this.#view.names.get(level), level, form);
  }

  /** Read the saved names again. Calls made meanwhile share one read. */
  load(): Promise<void> {
    const bridge = this.#bridge;
    if (bridge === null) return Promise.resolve();
    if (this.#loading !== null) return this.#loading;
    const generation = this.#generation;
    const loading = (async () => {
      try {
        const answer = await bridge.call("level-names", null);
        if (generation === this.#generation) this.#accept(answer);
        else void Promise.resolve().then(() => this.load());
      } catch {
        // Unread names read as numbers, as before; the next change notice reads again.
      } finally {
        this.#loading = null;
      }
    })();
    this.#loading = loading;
    return loading;
  }

  /** Name levels. Shows at once; the workspace saves behind, one save after another. */
  edit(edits: readonly LevelNameEdit[]): void {
    const bridge = this.#bridge;
    if (bridge === null || edits.length === 0) return;
    // A value that can't be a name is held in its cell with why, as the router names beside it
    // are; the rest of the gesture is saved. A cell typed again is a new value.
    const taken: LevelNameEdit[] = [];
    for (const edit of edits) {
      const key = levelKey(edit.level, edit.field);
      const problem = levelNameProblem(edit);
      if (problem === null) {
        this.#refused.delete(key);
        taken.push(edit);
      } else this.#refused.set(key, { value: edit.value, reason: problem });
    }
    if (taken.length === 0) {
      this.#publish();
      return;
    }
    const sequence = ++this.#sequence;
    const mine = taken.map((edit) => ({ ...edit, value: edit.value.trim() }));
    for (const edit of mine)
      this.#pending.set(levelKey(edit.level, edit.field), { value: edit.value, sequence });
    this.#publish();
    const save = this.#tail.then(() =>
      bridge.call("edit-level-names", JSON.parse(JSON.stringify(mine))),
    );
    this.#tail = save.catch(() => {});
    save.then(
      (answer) => {
        // What the workspace now holds; edits made since stay on top until their own answer.
        this.#forget((pending) => pending.sequence <= sequence);
        this.#generation += 1;
        this.#accept(answer);
      },
      (error: unknown) => {
        this.#forget((pending) => pending.sequence === sequence);
        this.#publish();
        this.#failed(`Level names not saved: ${message(error)}`);
      },
    );
  }

  #forget(matches: (pending: Pending) => boolean): void {
    for (const [key, pending] of [...this.#pending]) if (matches(pending)) this.#pending.delete(key);
  }

  #accept(answer: unknown): void {
    const value = (answer ?? {}) as { count?: unknown; levels?: unknown };
    if (typeof value.count === "number" && Number.isInteger(value.count) && value.count >= 1)
      this.#count = value.count;
    if (Array.isArray(value.levels)) {
      this.#saved = new Map();
      for (const row of value.levels as Partial<LevelNameEntry>[])
        if (typeof row?.level === "number")
          this.#saved.set(row.level, {
            name: typeof row.name === "string" ? row.name : "",
            short: typeof row.short === "string" ? row.short : "",
          });
    }
    this.#loaded = true;
    this.#publish();
  }

  #build(): LevelNamesView {
    const names = new Map(this.#saved);
    for (const [key, pending] of this.#pending) {
      const [level, field] = key.split(":") as [string, LevelNameForm];
      const number = Number(level);
      const entry = { name: "", short: "", ...names.get(number), [field]: pending.value };
      if (entry.name === "" && entry.short === "") names.delete(number);
      else names.set(number, entry);
    }
    return {
      loaded: this.#loaded,
      count: this.#count,
      names,
      saving: new Set(this.#pending.keys()),
      refused: new Map(this.#refused),
    };
  }

  #publish(): void {
    this.#view = this.#build();
    for (const listener of this.#listeners) listener();
  }
}

/** The page's level names: one router per page. */
export const levelNames = new LevelNamesStore();

let tourSampleLevelNames: ReadonlyMap<
  number,
  Pick<LevelNameEntry, "name" | "short">
> | null = null;
let tourSampleVersion = 0;
const tourSampleListeners = new Set<() => void>();

/**
 * Transient read-only level names shown during the Setup tour when the workspace has no custom
 * level names saved yet. Never persisted and never reported as saved level names.
 */
export function setTourSampleLevelNames(
  names: ReadonlyMap<number, Pick<LevelNameEntry, "name" | "short">> | null,
): void {
  if (tourSampleLevelNames === names) return;
  tourSampleLevelNames = names;
  tourSampleVersion += 1;
  for (const listener of tourSampleListeners) listener();
}

/** Active tour sample level names map, or null when the tour is not supplying sample level names. */
export function getTourSampleLevelNames(): ReadonlyMap<
  number,
  Pick<LevelNameEntry, "name" | "short">
> | null {
  return tourSampleLevelNames;
}

function subscribeTourSampleLevels(listener: () => void): () => void {
  tourSampleListeners.add(listener);
  return () => tourSampleListeners.delete(listener);
}

function tourSampleSnapshot(): number {
  return tourSampleVersion;
}

/**
 * How a level reads on this page, for column headings, the Levels panel and salvos: its name, or
 * `form: "short"` for where room is short. Until a level is named it reads `Level 3` and `L3`.
 * Draw with `useLevelNames()` so the heading follows a rename.
 */
export function levelName(level: number, form: LevelNameForm = "name"): string {
  const real = levelNames.view().names.get(level);
  if (real !== undefined) return levelLabel(real, level, form);
  if (levelNames.view().names.size === 0 && tourSampleLevelNames !== null) {
    const sample = tourSampleLevelNames.get(level);
    if (sample !== undefined) return levelLabel(sample, level, form);
  }
  return levelNames.label(level, form);
}

/** Re-renders when any level is named or when tour sample level names toggle. */
export function useLevelNames(store: LevelNamesStore = levelNames): LevelNamesView {
  useSyncExternalStore(
    subscribeTourSampleLevels,
    tourSampleSnapshot,
    tourSampleSnapshot,
  );
  return useSyncExternalStore(store.subscribe, store.view, store.view);
}

function message(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/^Error:\s*/u, "");
}
