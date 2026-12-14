import { z } from "zod";

/**
 * Hubble's own names for a router's levels, saved in the workspace with the router's connection
 * (owner default, Dec 12 2026: the router keeps its numbers). A level with no name reads as
 * before: "Level 3", and "L3" where room is short.
 */
export const LEVEL_NAMES_DOCUMENT_ID = "router-level-names";
export const MAX_LEVEL = 256;
export const MAX_LEVEL_NAME_LENGTH = 32;
export const MAX_LEVEL_SHORT_LENGTH = 8;

export interface LevelNameEntry {
  readonly level: number;
  /** "Video", "Audio 1"; empty when only the short name is set. */
  readonly name: string;
  /** "V", "A1"; empty when only the name is set. */
  readonly short: string;
}

/** Only named levels are kept, in level order. */
export interface LevelNamesDocument {
  readonly levels: readonly LevelNameEntry[];
}

export const EMPTY_LEVEL_NAMES: LevelNamesDocument = Object.freeze({ levels: Object.freeze([]) });

export type LevelNameForm = "name" | "short";

const oneLine = (max: number) =>
  z
    .string()
    .max(max * 2)
    .refine((value) => !/[\u0000-\u001F\u007F\u2028\u2029]/u.test(value), "must be one line")
    .refine((value) => Array.from(value).length <= max, `is ${String(max)} characters at most`);

export const LevelNameEditSchema = z.strictObject({
  level: z.int().min(1).max(MAX_LEVEL),
  field: z.enum(["name", "short"]),
  /** Empty takes the name away, and the level reads as before. */
  value: z.string().max(MAX_LEVEL_NAME_LENGTH * 2),
});
export const LevelNameEditsSchema = z.array(LevelNameEditSchema).min(1).max(MAX_LEVEL * 2);
export type LevelNameEdit = z.infer<typeof LevelNameEditSchema>;

const EntrySchema = z.object({
  level: z.int().min(1).max(MAX_LEVEL),
  name: oneLine(MAX_LEVEL_NAME_LENGTH).catch(""),
  short: oneLine(MAX_LEVEL_SHORT_LENGTH).catch(""),
});

/** A saved document as this version reads it: a row it can't read is left out, not refused. */
export function readLevelNames(value: unknown): LevelNamesDocument {
  const rows = z.object({ levels: z.array(z.unknown()).catch([]) }).catch({ levels: [] }).parse(
    value ?? {},
  ).levels;
  const byLevel = new Map<number, LevelNameEntry>();
  for (const row of rows) {
    const parsed = EntrySchema.safeParse(row);
    if (!parsed.success) continue;
    const name = parsed.data.name.trim();
    const short = parsed.data.short.trim();
    if (name === "" && short === "") continue;
    byLevel.set(parsed.data.level, { level: parsed.data.level, name, short });
  }
  return { levels: [...byLevel.values()].sort((left, right) => left.level - right.level) };
}

/** What is wrong with one edit, in the operator's words, or null. */
export function levelNameProblem(edit: LevelNameEdit): string | null {
  const value = edit.value.trim();
  if (/[\u0000-\u001F\u007F\u2028\u2029]/u.test(value)) return "A level name is one line";
  const max = edit.field === "name" ? MAX_LEVEL_NAME_LENGTH : MAX_LEVEL_SHORT_LENGTH;
  if (Array.from(value).length > max)
    return edit.field === "name"
      ? `A level name is ${String(max)} characters at most`
      : `A short name is ${String(max)} characters at most`;
  return null;
}

/** The document after `edits`, each applied in turn. Throws on an edit it can't take. */
export function applyLevelNameEdits(
  document: LevelNamesDocument,
  edits: readonly LevelNameEdit[],
): LevelNamesDocument {
  const byLevel = new Map(document.levels.map((entry) => [entry.level, entry]));
  for (const edit of edits) {
    const problem = levelNameProblem(edit);
    if (problem !== null) throw new LevelNameEditError(problem);
    const current = byLevel.get(edit.level) ?? { level: edit.level, name: "", short: "" };
    const next = { ...current, [edit.field]: edit.value.trim() };
    if (next.name === "" && next.short === "") byLevel.delete(edit.level);
    else byLevel.set(edit.level, next);
  }
  return { levels: [...byLevel.values()].sort((left, right) => left.level - right.level) };
}

export class LevelNameEditError extends Error {}

/**
 * How a level reads. A level with only a name uses it where room is short too, and one with only
 * a short name keeps "Level 3" as its name. With neither it reads as Hubble always has.
 */
export function levelLabel(
  entry: Pick<LevelNameEntry, "name" | "short"> | undefined,
  level: number,
  form: LevelNameForm = "name",
): string {
  if (form === "short") return entry?.short || entry?.name || `L${String(level)}`;
  return entry?.name || `Level ${String(level)}`;
}
