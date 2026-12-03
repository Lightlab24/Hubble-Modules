import { z } from "zod";

/**
 * Source and destination names kept on the router itself, for a router that lets a controller
 * change them. Ross Ultrix does, through its database's web interface.
 */
export interface RouterNameEntry {
  readonly address: number;
  readonly name: string;
  readonly description: string;
}

export interface RouterNameLists {
  readonly sources: readonly RouterNameEntry[];
  readonly destinations: readonly RouterNameEntry[];
  /** Why the router takes no renames right now, or null when it does. */
  readonly blocked: string | null;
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
  })
  .refine((change) => change.name !== undefined || change.description !== undefined, {
    message: "changes nothing",
  });
export const RouterNameChangesSchema = z.array(RouterNameChangeSchema).min(1).max(8192);
export type RouterNameChange = z.infer<typeof RouterNameChangeSchema>;

export interface RouterNamesService {
  /**
   * The lists as last read. `refresh` reads them from the router again, which can take
   * seconds on a large router; without it a read answers from what is held.
   */
  read(signal?: AbortSignal, options?: { readonly refresh?: boolean }): Promise<RouterNameLists>;
  /** All of one request's renames, or none: a row that no longer matches refuses the lot. */
  rename(changes: readonly RouterNameChange[], signal?: AbortSignal): Promise<void>;
  /** Start the first read now, in the background, so the Names tab opens without a wait. */
  prepare?(): void;
  close(): void;
}

/** A thrown rename or read failure whose words are for the operator. */
export class RouterNamesError extends Error {}
