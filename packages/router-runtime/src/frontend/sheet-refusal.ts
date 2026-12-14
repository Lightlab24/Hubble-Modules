/**
 * A sheet gesture the page would not take: a pasted value that is not a source, a pick while a
 * Take is going out, more routes than one Take holds. Nothing failed and nothing changed, so it is
 * never a toast (the owner's rule, Dec 14 2026: a refused value shows red where it was typed, with
 * its reason). The cells of the gesture keep what was typed, red, with the reason under the
 * pointer; the view's last line says the reason too. The next gesture on the sheet takes it away.
 */
export interface SheetRefusal {
  readonly reason: string;
  /** The gesture's cells by `sheetCellKey`, each with what was typed; null where it was a Delete. */
  readonly cells: ReadonlyMap<string, string | null>;
}

export const sheetCellKey = (rowId: string, columnId: string): string =>
  `${rowId}\u0000${columnId}`;

/** The refusal of one gesture: every cell it was for, with the one reason. */
export function sheetRefusal(
  reason: string,
  batch?: {
    readonly source: string;
    readonly edits: readonly {
      readonly rowId: string;
      readonly columnId: string;
      readonly value: string;
    }[];
  },
): SheetRefusal {
  const cells = new Map<string, string | null>();
  for (const { rowId, columnId, value } of batch?.edits ?? [])
    cells.set(sheetCellKey(rowId, columnId), batch?.source === "clear" ? null : value);
  return { reason: withoutFullStop(reason), cells };
}

/**
 * What a refused cell shows: the typed value (a Delete keeps the cell's own) and the reason as
 * Hubble's `invalid`. Null for a cell the refusal is not about.
 */
export function refusedCell(
  refusal: SheetRefusal | null,
  rowId: string,
  columnId: string,
): { readonly value?: string; readonly invalid: string } | null {
  const typed = refusal?.cells.get(sheetCellKey(rowId, columnId));
  if (refusal === null || typed === undefined) return null;
  return { ...(typed === null ? {} : { value: typed }), invalid: refusal.reason };
}

/** A last line has no full stop; a reason of two sentences keeps the one between them. */
export function withoutFullStop(text: string): string {
  return text.trim().replace(/\.$/u, "");
}
