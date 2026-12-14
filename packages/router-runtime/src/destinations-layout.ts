import { z } from "zod";

/**
 * How the Destinations view of a router's Routes and Salvos is laid out, saved with the page's
 * other preferences in the workspace's "router-view" document under `destinations`:
 *
 * - `sourcesFolded`: the Sources lane is folded to All and the kept levels. It starts open the
 *   first time a router's page is shown, and after that opens as the operator last left it
 *   (owner, Dec 12 2026).
 * - `keptLevels`: the levels ticked in the Columns menu ("Show when folded"), shown beside All
 *   while the lane is folded. Level numbers, in order, each once.
 *
 * Both are layout, not routing: nothing here reaches the router.
 */
export interface DestinationsLayout {
  readonly sourcesFolded: boolean;
  readonly keptLevels: readonly number[];
}

export const DEFAULT_DESTINATIONS_LAYOUT: DestinationsLayout = Object.freeze({
  sourcesFolded: false,
  keptLevels: Object.freeze([]) as readonly number[],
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

export const DestinationsLayoutSchema = z
  .object({
    sourcesFolded: z.boolean().catch(false),
    keptLevels: z
      .array(z.unknown())
      .catch([])
      .transform((values) =>
        cleanLevels(
          values.filter((value): value is number => typeof value === "number"),
        ),
      ),
  })
  .catch({ sourcesFolded: false, keptLevels: [] });

/** A saved layout, or the first-time layout for anything an older or damaged copy holds. */
export function readDestinationsLayout(value: unknown): DestinationsLayout {
  return DestinationsLayoutSchema.parse(value ?? {});
}

/** What a save accepts: exactly these two fields, as the page sends them. */
export const DestinationsLayoutInputSchema = z
  .strictObject({
    sourcesFolded: z.boolean(),
    keptLevels: z.array(z.int().min(1).max(MAX_LEVEL)).max(MAX_LEVEL),
  })
  .transform(({ sourcesFolded, keptLevels }): DestinationsLayout => ({
    sourcesFolded,
    keptLevels: cleanLevels(keptLevels),
  }));

export function withSourcesFolded(
  layout: DestinationsLayout,
  sourcesFolded: boolean,
): DestinationsLayout {
  return layout.sourcesFolded === sourcesFolded
    ? layout
    : { ...layout, sourcesFolded };
}

/** Tick or untick one level in the Columns menu. */
export function withKeptLevel(
  layout: DestinationsLayout,
  level: number,
  kept: boolean,
): DestinationsLayout {
  const has = layout.keptLevels.includes(level);
  if (has === kept) return layout;
  return {
    ...layout,
    keptLevels: kept
      ? cleanLevels([...layout.keptLevels, level])
      : layout.keptLevels.filter((candidate) => candidate !== level),
  };
}

/** Exactly these kept levels, such as the kit's own "Shown when collapsed" choice reports. */
export function withKeptLevels(
  layout: DestinationsLayout,
  levels: readonly number[],
): DestinationsLayout {
  const next = cleanLevels(levels);
  return next.length === layout.keptLevels.length &&
    next.every((level, index) => layout.keptLevels[index] === level)
    ? layout
    : { ...layout, keptLevels: next };
}

export function destinationsLayoutsEqual(
  left: DestinationsLayout,
  right: DestinationsLayout,
): boolean {
  return (
    left.sourcesFolded === right.sourcesFolded &&
    left.keptLevels.length === right.keptLevels.length &&
    left.keptLevels.every((level, index) => right.keptLevels[index] === level)
  );
}
