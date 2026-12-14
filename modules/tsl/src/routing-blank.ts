import type { RoutingRow } from "./routing.js";

/**
 * The cells of a camera that may be left blank but that it cannot work without (routing document
 * version 2). A blank one is not an error: it is saved as it is, the cell is drawn not valid with
 * the reason, and the camera takes no part in routing until it is filled in. It is never read as
 * a number: a blank Output is no output, not output 0 or 1. A camera's name may be blank and
 * changes nothing, and a camera with no router has its own words (routing-view.ts).
 */
export const NEEDED = {
  address: { label: "Address", reason: "Address is not set, so this camera never goes on air" },
  screen: { label: "Screen", reason: "Screen is not set, so this camera never goes on air" },
  indicator: { label: "On-air lamp", reason: "On-air lamp is not picked, so this camera never goes on air" },
  destination: { label: "Output", reason: "Output is not set, so this camera is not routed" },
  source: { label: "Source", reason: "Source is not set, so this camera is not routed" },
  level: { label: "Level", reason: "Level is not set, so this camera is not routed" },
} as const;
export type NeededField = keyof typeof NEEDED;
const FIELDS = Object.keys(NEEDED) as NeededField[];
type Needed = Pick<RoutingRow, NeededField>;
/** A camera with every needed cell filled in: what the routing engine takes. */
export type SetUp<Row extends Needed = RoutingRow> = Row & { [Field in NeededField]: NonNullable<Row[Field]> };

/** The needed cells a camera has blank, in the sheet's order. */
export const unset = (row: Needed): NeededField[] => FIELDS.filter((field) => row[field] === null);
export const isSetUp = <Row extends Needed>(row: Row): row is SetUp<Row> => unset(row).length === 0;
/** Why a blank cell is drawn not valid, or nothing for a cell that is filled in or may be blank. */
export const unsetReason = (row: Needed, field: string): string =>
  field in NEEDED && row[field as NeededField] === null ? NEEDED[field as NeededField].reason : "";
/** A camera's routing status while it is not set up: "Not set up · no Output or Source". */
export const notSetUp = (row: Needed): string => {
  const labels = unset(row).map((field) => NEEDED[field].label);
  return `Not set up · no ${labels.length > 1 ? `${labels.slice(0, -1).join(", ")} or ${labels.at(-1)!}` : labels[0]!}`;
};
