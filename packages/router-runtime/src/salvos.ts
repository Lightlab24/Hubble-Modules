import { z } from "zod";

/**
 * Salvos: saved sets of routes for one router connection, kept in the module's
 * `router-salvos` document. The page and the worker both apply edits with
 * `applySalvoEdits`, so what a window shows before a save is what gets saved.
 */
export const SALVO_DOCUMENT_ID = "router-salvos";
export const MAX_SALVOS = 256;
export const MAX_SALVO_ROWS = 256;
export const MAX_SALVO_NAME_LENGTH = 64;

const Address = z.int().min(1).max(65536);
const Level = z.int().min(1).max(256);
const SalvoName = z
  .string()
  .trim()
  .min(1, "Enter a salvo name")
  .max(MAX_SALVO_NAME_LENGTH, "Salvo names are 64 characters at most")
  .refine(
    (value) => !/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/u.test(value),
    "Enter a single-line salvo name",
  );

export const SalvoRouteSchema = z.strictObject({
  level: Level,
  source: Address,
});
export const SalvoRowSchema = z.strictObject({
  id: z.uuid(),
  /** Null is a row set up for a destination not typed yet. */
  destination: Address.nullable(),
  routes: z.array(SalvoRouteSchema).max(256),
});
export const SalvoSchema = z.strictObject({
  id: z.uuid(),
  name: SalvoName,
  rows: z.array(SalvoRowSchema).max(MAX_SALVO_ROWS),
});
/**
 * A Hubble salvo also stored in the router's own salvo memory ("Also on router"), where the
 * router's protocol documents how one is stored (Quartz, AN65 section 3.11). `routes` is
 * `salvoRoutesKey` of the salvo as it was stored, so the page can say when it changed since.
 * Kept beside `salvos`, not in a salvo, so a module from before it still reads every salvo (a
 * salvo is a strict object) and keeps this list as it was when it saves.
 */
export const SalvoOnRouterSchema = z.strictObject({
  salvoId: z.uuid(),
  routerSalvo: z.int().min(1).max(256),
  routes: z.string().regex(/^[0-9a-f]{8}$/u),
});
export const SalvoDocumentSchema = z
  .object({
    salvos: z.array(SalvoSchema).max(MAX_SALVOS).default([]),
    // An unreadable list never costs the salvos: it reads as none kept on the router.
    onRouter: z.array(SalvoOnRouterSchema).max(MAX_SALVOS).optional().catch(undefined),
  })
  .catchall(z.json());

export type SalvoRoute = z.infer<typeof SalvoRouteSchema>;
export type SalvoRow = z.infer<typeof SalvoRowSchema>;
export type Salvo = z.infer<typeof SalvoSchema>;
export type SalvoDocument = z.infer<typeof SalvoDocumentSchema>;
export type SalvoOnRouter = z.infer<typeof SalvoOnRouterSchema>;

export const EMPTY_SALVO_DOCUMENT: SalvoDocument = Object.freeze({
  salvos: [],
}) as SalvoDocument;

/** A saved document, or an empty one when it can't be read as salvos. */
export function readSalvoDocument(value: unknown): SalvoDocument {
  const parsed = SalvoDocumentSchema.safeParse(value ?? {});
  return parsed.success ? normalizeDocument(parsed.data) : EMPTY_SALVO_DOCUMENT;
}

const RowTarget = z.union([
  z.strictObject({ rowId: z.uuid() }),
  /** A destination's row, made from the first empty row or added as `newRowId`. */
  z.strictObject({ destination: Address, newRowId: z.uuid() }),
]);

export const SalvoSourceChangeSchema = z.strictObject({
  target: RowTarget,
  levels: z.array(Level).min(1).max(256).readonly(),
  /** Null takes these levels out of the salvo. */
  source: Address.nullable(),
});
export type SalvoSourceChange = z.infer<typeof SalvoSourceChangeSchema>;

export const SalvoEditSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("add-salvo"),
    salvoId: z.uuid(),
    name: SalvoName,
  }),
  z.strictObject({
    type: z.literal("rename-salvo"),
    salvoId: z.uuid(),
    name: SalvoName,
  }),
  z.strictObject({ type: z.literal("delete-salvo"), salvoId: z.uuid() }),
  z.strictObject({
    type: z.literal("restore-salvo"),
    salvo: SalvoSchema,
    index: z.int().min(0).max(MAX_SALVOS),
  }),
  z.strictObject({
    type: z.literal("set-row-count"),
    salvoId: z.uuid(),
    count: z.int().min(0).max(MAX_SALVO_ROWS),
    /** Identities for the rows this adds, used in order. */
    rowIds: z.array(z.uuid()).max(MAX_SALVO_ROWS),
  }),
  z.strictObject({
    type: z.literal("restore-rows"),
    salvoId: z.uuid(),
    rows: z.array(SalvoRowSchema).max(MAX_SALVO_ROWS),
    index: z.int().min(0).max(MAX_SALVO_ROWS),
  }),
  z.strictObject({
    type: z.literal("set-destination"),
    salvoId: z.uuid(),
    rowId: z.uuid(),
    destination: Address.nullable(),
  }),
  z.strictObject({
    type: z.literal("set-sources"),
    salvoId: z.uuid(),
    changes: z.array(SalvoSourceChangeSchema).min(1).max(4096),
  }),
  z.strictObject({
    type: z.literal("remove-destination"),
    salvoId: z.uuid(),
    destination: Address,
  }),
  /** The router acknowledged storing this salvo as its salvo `routerSalvo` (the worker's edit). */
  z.strictObject({
    type: z.literal("keep-on-router"),
    salvoId: z.uuid(),
    routerSalvo: z.int().min(1).max(256),
    routes: z.string().regex(/^[0-9a-f]{8}$/u),
  }),
  /** Hubble stops keeping this salvo on the router. Nothing is sent to the router. */
  z.strictObject({ type: z.literal("forget-on-router"), salvoId: z.uuid() }),
]);
export type SalvoEdit = z.infer<typeof SalvoEditSchema>;
export const SalvoEditsSchema = z.array(SalvoEditSchema).min(1).max(64);
/** What a page may save: only the worker notes a salvo as stored on the router, once it is. */
export const PageSalvoEditsSchema = SalvoEditsSchema.refine(
  (edits) => edits.every(({ type }) => type !== "keep-on-router"),
  "Only the router's answer marks a salvo as kept on it",
);

/**
 * Why an edit can't apply.
 * - `refused`: the value itself (a name another salvo has, a destination already in the salvo, one
 *   more than a limit holds). Nothing is wrong: the page says it where the value was typed.
 * - `gone`: the salvo or the row was deleted meanwhile, in another window.
 * - `fault`: the page's own bookkeeping went wrong.
 */
export type SalvoEditErrorKind = "refused" | "gone" | "fault";

export class SalvoEditError extends Error {
  constructor(
    message: string,
    readonly kind: SalvoEditErrorKind = "refused",
  ) {
    super(message);
  }
}

/** Apply edits in order. Throws `SalvoEditError` with words for the operator. */
export function applySalvoEdits(
  document: SalvoDocument,
  edits: readonly SalvoEdit[],
): SalvoDocument {
  let salvos = document.salvos.map(cloneSalvo);
  let onRouter = document.onRouter;
  for (const edit of edits) {
    if (edit.type === "keep-on-router") {
      requireSalvo(salvos, edit.salvoId);
      // Storing replaces whatever that router salvo held, another Hubble salvo's copy included.
      onRouter = [
        ...(onRouter ?? []).filter(
          ({ salvoId, routerSalvo }) =>
            salvoId !== edit.salvoId && routerSalvo !== edit.routerSalvo,
        ),
        { salvoId: edit.salvoId, routerSalvo: edit.routerSalvo, routes: edit.routes },
      ];
    } else if (edit.type === "forget-on-router")
      onRouter = (onRouter ?? []).filter(({ salvoId }) => salvoId !== edit.salvoId);
    else salvos = applyOne(salvos, edit);
  }
  // A deleted salvo is no longer kept on the router by Hubble; Undo brings the salvo back alone.
  if (onRouter !== undefined) {
    const ids = new Set(salvos.map(({ id }) => id));
    onRouter = onRouter.filter(({ salvoId }) => ids.has(salvoId));
  }
  return onRouter === undefined ? { ...document, salvos } : { ...document, salvos, onRouter };
}

/** Where Hubble keeps this salvo on the router, if it does. */
export function salvoOnRouter(
  document: SalvoDocument,
  salvoId: string,
): SalvoOnRouter | undefined {
  return document.onRouter?.find((item) => item.salvoId === salvoId);
}

/**
 * A short fingerprint of what a salvo routes (FNV-1a over its routes in order), the same in the
 * worker and the page: the page compares it with the one stored to say the router's copy is older.
 */
export function salvoRoutesKey(salvo: Salvo): string {
  const routes = salvo.rows
    .flatMap(({ destination, routes }) =>
      destination === null ? [] : routes.map(({ level, source }) => [destination, level, source]),
    )
    .sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!)
    .map((route) => route.join(":"))
    .join(",");
  let hash = 0x811c9dc5;
  for (let index = 0; index < routes.length; index++) {
    hash ^= routes.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function applyOne(salvos: Salvo[], edit: SalvoEdit): Salvo[] {
  switch (edit.type) {
    case "add-salvo": {
      if (salvos.some(({ id }) => id === edit.salvoId)) return salvos;
      if (salvos.length >= MAX_SALVOS)
        throw new SalvoEditError(
          `A router keeps ${String(MAX_SALVOS)} salvos at most`,
        );
      assertUniqueName(salvos, edit.name, null);
      return [...salvos, { id: edit.salvoId, name: edit.name, rows: [] }];
    }
    case "rename-salvo": {
      const salvo = requireSalvo(salvos, edit.salvoId);
      assertUniqueName(salvos, edit.name, salvo.id);
      salvo.name = edit.name;
      return salvos;
    }
    case "delete-salvo":
      return salvos.filter(({ id }) => id !== edit.salvoId);
    case "restore-salvo": {
      if (salvos.some(({ id }) => id === edit.salvo.id)) return salvos;
      assertUniqueName(salvos, edit.salvo.name, null);
      const next = [...salvos];
      next.splice(
        Math.min(edit.index, next.length),
        0,
        normalizeSalvo(edit.salvo),
      );
      return next.slice(0, MAX_SALVOS);
    }
    case "set-row-count": {
      const salvo = requireSalvo(salvos, edit.salvoId);
      if (edit.count < salvo.rows.length) {
        salvo.rows = salvo.rows.slice(0, edit.count);
        return salvos;
      }
      const used = new Set(salvo.rows.map(({ id }) => id));
      const ids = edit.rowIds.filter((id) => !used.has(id));
      const missing = edit.count - salvo.rows.length;
      if (ids.length < missing)
        throw new SalvoEditError("Salvo rows need new identities", "fault");
      for (const id of ids.slice(0, missing))
        salvo.rows.push({ id, destination: null, routes: [] });
      return salvos;
    }
    case "restore-rows": {
      const salvo = requireSalvo(salvos, edit.salvoId);
      const used = new Set(salvo.rows.map(({ id }) => id));
      const destinations = new Set(
        salvo.rows.flatMap(({ destination }) =>
          destination === null ? [] : [destination],
        ),
      );
      const rows = edit.rows
        .filter(({ id }) => !used.has(id))
        .map((row) => ({
          ...normalizeRow(row),
          // A destination taken since cannot come back twice.
          destination:
            row.destination !== null && destinations.has(row.destination)
              ? null
              : row.destination,
        }));
      salvo.rows.splice(Math.min(edit.index, salvo.rows.length), 0, ...rows);
      salvo.rows = salvo.rows.slice(0, MAX_SALVO_ROWS);
      return salvos;
    }
    case "set-destination": {
      const salvo = requireSalvo(salvos, edit.salvoId);
      const row = salvo.rows.find(({ id }) => id === edit.rowId);
      if (!row) throw new SalvoEditError("That salvo row is gone", "gone");
      if (
        edit.destination !== null &&
        salvo.rows.some(
          (other) =>
            other.id !== row.id && other.destination === edit.destination,
        )
      )
        throw new SalvoEditError(
          `Destination ${String(edit.destination)} is already in ${salvo.name}`,
        );
      row.destination = edit.destination;
      return salvos;
    }
    case "set-sources": {
      const salvo = requireSalvo(salvos, edit.salvoId);
      for (const change of edit.changes) {
        // Taking levels out never sets up a row for a destination the salvo lacks.
        const row = rowForTarget(salvo, change.target, change.source !== null);
        if (row === null) continue;
        const levels = new Set(change.levels);
        const kept = row.routes.filter(({ level }) => !levels.has(level));
        row.routes =
          change.source === null
            ? kept
            : [
                ...kept,
                ...[...levels].map((level) => ({
                  level,
                  source: change.source!,
                })),
              ].sort((left, right) => left.level - right.level);
      }
      return salvos;
    }
    case "keep-on-router":
    case "forget-on-router":
      return salvos;
    case "remove-destination": {
      const salvo = requireSalvo(salvos, edit.salvoId);
      salvo.rows = salvo.rows.filter(
        ({ destination }) => destination !== edit.destination,
      );
      return salvos;
    }
  }
}

function rowForTarget(
  salvo: Salvo,
  target: SalvoSourceChange["target"],
  create: boolean,
): SalvoRow | null {
  if ("rowId" in target) {
    const row = salvo.rows.find(({ id }) => id === target.rowId);
    if (!row) throw new SalvoEditError("That salvo row is gone", "gone");
    return row;
  }
  const existing = salvo.rows.find(
    ({ destination }) => destination === target.destination,
  );
  if (existing) return existing;
  if (!create) return null;
  const empty = salvo.rows.find(
    ({ destination, routes }) => destination === null && routes.length === 0,
  );
  if (empty) {
    empty.destination = target.destination;
    return empty;
  }
  if (salvo.rows.length >= MAX_SALVO_ROWS)
    throw new SalvoEditError(
      `A salvo holds ${String(MAX_SALVO_ROWS)} destinations at most`,
    );
  if (salvo.rows.some(({ id }) => id === target.newRowId))
    throw new SalvoEditError("Salvo rows need new identities", "fault");
  const row: SalvoRow = {
    id: target.newRowId,
    destination: target.destination,
    routes: [],
  };
  salvo.rows.push(row);
  return row;
}

function requireSalvo(salvos: readonly Salvo[], id: string): Salvo {
  const salvo = salvos.find((item) => item.id === id);
  if (!salvo) throw new SalvoEditError("That salvo is gone", "gone");
  return salvo;
}

function assertUniqueName(
  salvos: readonly Salvo[],
  name: string,
  except: string | null,
): void {
  const wanted = name.trim().toLocaleLowerCase("en-US");
  if (
    salvos.some(
      (salvo) =>
        salvo.id !== except &&
        salvo.name.trim().toLocaleLowerCase("en-US") === wanted,
    )
  )
    throw new SalvoEditError(`A salvo is already called ${name.trim()}`);
}

function cloneSalvo(salvo: Salvo): Salvo {
  return {
    ...salvo,
    rows: salvo.rows.map((row) => ({
      ...row,
      routes: row.routes.map((route) => ({ ...route })),
    })),
  };
}

function normalizeRow(row: SalvoRow): SalvoRow {
  const byLevel = new Map<number, number>();
  for (const { level, source } of row.routes) byLevel.set(level, source);
  return {
    id: row.id,
    destination: row.destination,
    routes: [...byLevel]
      .sort(([left], [right]) => left - right)
      .map(([level, source]) => ({ level, source })),
  };
}

function normalizeSalvo(salvo: Salvo): Salvo {
  const seenRows = new Set<string>();
  const seenDestinations = new Set<number>();
  const rows: SalvoRow[] = [];
  for (const raw of salvo.rows) {
    if (seenRows.has(raw.id)) continue;
    seenRows.add(raw.id);
    const row = normalizeRow(raw);
    if (row.destination !== null) {
      if (seenDestinations.has(row.destination)) row.destination = null;
      else seenDestinations.add(row.destination);
    }
    rows.push(row);
  }
  return { id: salvo.id, name: salvo.name.trim(), rows };
}

function normalizeDocument(document: SalvoDocument): SalvoDocument {
  const ids = new Set<string>();
  const salvos: Salvo[] = [];
  for (const salvo of document.salvos) {
    if (ids.has(salvo.id)) continue;
    ids.add(salvo.id);
    salvos.push(normalizeSalvo(salvo));
  }
  return { ...document, salvos };
}

/** The first "Salvo N" no salvo already uses. */
export function nextSalvoName(salvos: readonly { readonly name: string }[]) {
  const used = new Set(
    salvos.map(({ name }) => name.trim().toLocaleLowerCase("en-US")),
  );
  let index = 1;
  while (used.has(`salvo ${String(index)}`)) index++;
  return `Salvo ${String(index)}`;
}

/** A salvo by its saved identity, or by a typed name. */
export function findSalvo(
  salvos: readonly Salvo[],
  reference: string,
): Salvo | undefined {
  const text = reference.trim();
  if (text === "") return undefined;
  const wanted = text.toLocaleLowerCase("en-US");
  return (
    salvos.find(({ id }) => id === text) ??
    salvos.find(
      ({ name }) => name.trim().toLocaleLowerCase("en-US") === wanted,
    )
  );
}

export interface SalvoMapping {
  readonly destination: number;
  readonly source: number;
  readonly levels: readonly number[];
}

/** What a recall routes: one mapping per destination and source. */
export function salvoMappings(salvo: Salvo): readonly SalvoMapping[] {
  const mappings: SalvoMapping[] = [];
  for (const row of salvo.rows) {
    if (row.destination === null || row.routes.length === 0) continue;
    const bySource = new Map<number, number[]>();
    for (const { level, source } of row.routes)
      bySource.set(source, [...(bySource.get(source) ?? []), level]);
    for (const [source, levels] of bySource)
      mappings.push({
        destination: row.destination,
        source,
        levels: [...levels].sort((left, right) => left - right),
      });
  }
  return mappings;
}

/** Destinations this salvo routes something to. */
export function salvoDestinationCount(salvo: Salvo): number {
  return salvo.rows.filter(
    ({ destination, routes }) => destination !== null && routes.length > 0,
  ).length;
}

/** "5 DST · L1–17" for the salvo list. */
export function salvoSummary(salvo: Salvo): string {
  const levels = new Set<number>();
  for (const row of salvo.rows)
    if (row.destination !== null)
      for (const { level } of row.routes) levels.add(level);
  const count = salvoDestinationCount(salvo);
  if (count === 0)
    return salvo.rows.length === 0
      ? "Empty"
      : `${String(salvo.rows.length)} ${salvo.rows.length === 1 ? "row" : "rows"} set up`;
  return `${String(count)} DST · ${levelRangeLabel([...levels])}`;
}

/** "L1–17", "L1, L3" or "L1–4, L9". */
export function levelRangeLabel(levels: readonly number[]): string {
  const sorted = [...new Set(levels)].sort((left, right) => left - right);
  const parts: string[] = [];
  for (let index = 0; index < sorted.length; ) {
    const first = sorted[index]!;
    let last = first;
    while (sorted[index + 1] === last + 1) last = sorted[++index]!;
    index++;
    parts.push(
      first === last ? `L${String(first)}` : `L${String(first)}–${String(last)}`,
    );
  }
  return parts.join(", ");
}

export interface SalvoRouterMatch {
  /** Destinations the salvo routes something to. */
  readonly total: number;
  /** Of those, how many have every salvo level on the router now. */
  readonly onRouter: number;
}

/** How much of a salvo the router has now. `current` is null when a level's route is unknown. */
export function salvoRouterMatch(
  salvo: Salvo,
  current: (destination: number, level: number) => number | null | undefined,
): SalvoRouterMatch {
  let total = 0;
  let onRouter = 0;
  for (const row of salvo.rows) {
    if (row.destination === null || row.routes.length === 0) continue;
    total++;
    if (
      row.routes.every(
        ({ level, source }) => current(row.destination!, level) === source,
      )
    )
      onRouter++;
  }
  return { total, onRouter };
}

/** True while the router has every route of a salvo that routes something. */
export function salvoIsOnRouter(match: SalvoRouterMatch): boolean {
  return match.total > 0 && match.onRouter === match.total;
}
