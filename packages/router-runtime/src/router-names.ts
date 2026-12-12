import { z } from "zod";

/**
 * Source and destination names kept on the router itself. Ross Ultrix keeps a name and a
 * description in its database; an AJA KUMO keeps two lines, which Hubble joins for keys and lists;
 * a Blackmagic Videohub keeps one label; an Evertz Quartz has names Hubble only reads.
 */
export interface RouterNameEntry {
  readonly address: number;
  /** The name Hubble shows on keys and in lists. On a KUMO it is the two lines joined. */
  readonly name: string;
  readonly description: string;
  /** A KUMO's two lines, as the router keeps them. */
  readonly line1?: string;
  readonly line2?: string;
}

/** What one router keeps for a name, and so which columns the Names tab shows. */
export type RouterNameLayout =
  /** Ross Ultrix: Name and Description. */
  | "name-description"
  /** AJA KUMO: Line 1 and Line 2, and the joined name beside them. */
  | "two-lines"
  /** Blackmagic Videohub and Evertz Quartz: one name. */
  | "name";

/** A field the operator can type in. */
export type RouterNameField = "name" | "description" | "line1" | "line2";

export interface RouterNameLists {
  readonly sources: readonly RouterNameEntry[];
  readonly destinations: readonly RouterNameEntry[];
  /** Why the router takes no renames right now, or null when it does. */
  readonly blocked: string | null;
  /** Absent on a module that predates it: Name and Description, as on a Ross. */
  readonly layout?: RouterNameLayout;
  /** The most characters one field holds on this router. */
  readonly maxLength?: number;
  /** The connection's name, for the last line ("Flypack · 2 names changed"). */
  readonly router?: string;
}

/** The fields a layout lets the operator type in. */
export function nameFields(layout: RouterNameLayout): readonly RouterNameField[] {
  switch (layout) {
    case "two-lines":
      return ["line1", "line2"];
    case "name":
      return ["name"];
    default:
      return ["name", "description"];
  }
}

/** What a KUMO shows for its two lines on keys and in lists: the lines that have words, joined. */
export function joinedLines(line1: string, line2: string): string {
  return [line1, line2]
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" ")
    .slice(0, 128);
}

const text = z
  .string()
  .max(256)
  .refine((value) => !/[\u0000-\u001F\u007F\u2028\u2029]/u.test(value), "must be one line");

export const RouterNameChangeSchema = z
  .strictObject({
    kind: z.enum(["source", "destination"]),
    address: z.int().min(1).max(65_536),
    /** The name on screen before the edit; a row that changed meanwhile is refused. */
    expectedName: z.string().max(256),
    name: text.refine((value) => value.trim().length > 0, "can't be empty").optional(),
    description: text.optional(),
    line1: text.optional(),
    line2: text.optional(),
  })
  .refine(
    (change) =>
      change.name !== undefined ||
      change.description !== undefined ||
      change.line1 !== undefined ||
      change.line2 !== undefined,
    { message: "changes nothing" },
  );
export const RouterNameChangesSchema = z.array(RouterNameChangeSchema).min(1).max(8192);
export type RouterNameChange = z.infer<typeof RouterNameChangeSchema>;

export interface RouterNamesService {
  /**
   * The lists as last read. `refresh` reads them from the router again, which can take
   * seconds on a large router; without it a read answers from what is held.
   */
  read(signal?: AbortSignal, options?: { readonly refresh?: boolean }): Promise<RouterNameLists>;
  /**
   * The renames of one request. Ross takes all of them or none: a row that no longer matches
   * refuses the lot. A KUMO or Videohub takes them one at a time, so a failure part way leaves the
   * ones before it on the router; the page reads the names again and keeps the rest typed.
   */
  rename(changes: readonly RouterNameChange[], signal?: AbortSignal): Promise<void>;
  /** Start the first read now, in the background, so the Names tab opens without a wait. */
  prepare?(): void;
  close(): void;
}

/** A thrown rename or read failure whose words are for the operator. */
export class RouterNamesError extends Error {}
