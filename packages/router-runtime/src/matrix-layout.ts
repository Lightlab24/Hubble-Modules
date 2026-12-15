import { z } from "zod";

/**
 * How the Matrix view's "Levels to change" panel was last left, saved with the page's other
 * preferences in the workspace's "router-view" document under `matrix`, beside `destinations`.
 * Routes and Salvos each keep their own, because a press on Routes changes live routes and one on
 * Salvos changes a salvo: a choice made in one must not change what a press does in the other.
 *
 * - `levelsOpen`: no longer read. Levels to change was a panel docked beside the crosspoints, and
 *   this was its fold; it is a popover under the Levels picker now, closed until pressed. The
 *   field stays so a document an earlier version saved reads and saves whole.
 * - `tickedLevels`: the levels ticked, which a press changes. Null for every level, including
 *   levels the router gains later. Level numbers, in order, each once; empty for none.
 *
 * An older file, with no `matrix`, reads as both parts null: as the page was before this was saved.
 * Both are layout, not routing: nothing here reaches the router.
 */
export interface MatrixLevelsLayout {
  readonly levelsOpen: boolean | null;
  readonly tickedLevels: readonly number[] | null;
}

export interface MatrixLayout {
  readonly routes: MatrixLevelsLayout;
  readonly salvos: MatrixLevelsLayout;
}

export type MatrixLayoutPart = keyof MatrixLayout;

export const DEFAULT_MATRIX_LEVELS_LAYOUT: MatrixLevelsLayout = Object.freeze({
  levelsOpen: null,
  tickedLevels: null,
});

export const DEFAULT_MATRIX_LAYOUT: MatrixLayout = Object.freeze({
  routes: DEFAULT_MATRIX_LEVELS_LAYOUT,
  salvos: DEFAULT_MATRIX_LEVELS_LAYOUT,
});

const MAX_LEVEL = 256;

/** Level numbers as they are saved: whole, 1 to 256, in order, each once. */
function cleanLevels(levels: readonly number[]): readonly number[] {
  return [
    ...new Set(
      levels.filter(
        (level) => Number.isInteger(level) && level >= 1 && level <= MAX_LEVEL,
      ),
    ),
  ].sort((left, right) => left - right);
}

/** A saved part, or null fields for anything an older or damaged copy holds. */
const MatrixLevelsLayoutSchema = z
  .object({
    levelsOpen: z.boolean().nullable().catch(null),
    tickedLevels: z
      .array(z.unknown())
      .nullable()
      .catch(null)
      .transform((values) =>
        values === null
          ? null
          : cleanLevels(
              values.filter(
                (value): value is number => typeof value === "number",
              ),
            ),
      ),
  })
  .catch({ levelsOpen: null, tickedLevels: null });

const MatrixLayoutSchema = z
  .object({
    routes: MatrixLevelsLayoutSchema.optional(),
    salvos: MatrixLevelsLayoutSchema.optional(),
  })
  .catch({});

/** A saved layout, or the first-time layout for anything an older or damaged copy holds. */
export function readMatrixLayout(value: unknown): MatrixLayout {
  const read = MatrixLayoutSchema.parse(value ?? {});
  return {
    routes: read.routes ?? DEFAULT_MATRIX_LEVELS_LAYOUT,
    salvos: read.salvos ?? DEFAULT_MATRIX_LEVELS_LAYOUT,
  };
}

const MatrixLevelsLayoutInputSchema = z.strictObject({
  levelsOpen: z.boolean().nullable(),
  tickedLevels: z
    .array(z.int().min(1).max(MAX_LEVEL))
    .max(MAX_LEVEL)
    .nullable(),
});

/** What a save accepts: both parts, exactly these fields, as the page sends them. */
export const MatrixLayoutInputSchema = z
  .strictObject({
    routes: MatrixLevelsLayoutInputSchema,
    salvos: MatrixLevelsLayoutInputSchema,
  })
  .transform((layout): MatrixLayout => ({
    routes: {
      levelsOpen: layout.routes.levelsOpen,
      tickedLevels:
        layout.routes.tickedLevels === null
          ? null
          : cleanLevels(layout.routes.tickedLevels),
    },
    salvos: {
      levelsOpen: layout.salvos.levelsOpen,
      tickedLevels:
        layout.salvos.tickedLevels === null
          ? null
          : cleanLevels(layout.salvos.tickedLevels),
    },
  }));

/** The layout as JSON for the save call. */
export function matrixLayoutJson(layout: MatrixLayout): {
  routes: { levelsOpen: boolean | null; tickedLevels: number[] | null };
  salvos: { levelsOpen: boolean | null; tickedLevels: number[] | null };
} {
  const part = (value: MatrixLevelsLayout) => ({
    levelsOpen: value.levelsOpen,
    tickedLevels: value.tickedLevels === null ? null : [...value.tickedLevels],
  });
  return { routes: part(layout.routes), salvos: part(layout.salvos) };
}

/** The ticked levels a saved part means on a router with these levels. */
export function tickedLevelsOf(
  part: MatrixLevelsLayout,
  configuredLevels: readonly number[],
): readonly number[] {
  if (part.tickedLevels === null) return configuredLevels;
  const saved = new Set(part.tickedLevels);
  return configuredLevels.filter((level) => saved.has(level));
}

/**
 * A new choice of ticked levels, as it is saved: null when it is every level the router has,
 * so a level the router gains later is ticked too.
 */
export function withTickedLevels(
  layout: MatrixLayout,
  part: MatrixLayoutPart,
  ticked: readonly number[],
  configuredLevels: readonly number[],
): MatrixLayout {
  const chosen = cleanLevels(ticked);
  const every =
    configuredLevels.length > 0 &&
    configuredLevels.every((level) => chosen.includes(level));
  const next = every ? null : chosen;
  const current = layout[part].tickedLevels;
  if (
    next === current ||
    (next !== null &&
      current !== null &&
      next.length === current.length &&
      next.every((level, index) => current[index] === level))
  )
    return layout;
  return { ...layout, [part]: { ...layout[part], tickedLevels: next } };
}

export function withLevelsOpen(
  layout: MatrixLayout,
  part: MatrixLayoutPart,
  open: boolean,
): MatrixLayout {
  return layout[part].levelsOpen === open
    ? layout
    : { ...layout, [part]: { ...layout[part], levelsOpen: open } };
}
