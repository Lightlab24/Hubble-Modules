import { GRAPH_HEIGHT_MAX, GRAPH_HEIGHT_MIN } from "./graph-fit.js";
import { SCALE_MAX_MS, SCALE_MIN_MS, SPANS, type PingDocument, type SpanId } from "./model.js";

/**
 * Where one window of the Ping page is: the sheet it has open, how much time it shows (Show last),
 * the timeline's scale and how tall the timeline is. Each window has its own, so two windows showing
 * Ping share the devices, settings, sheets and layout but never move each other, as Cyanview's
 * windows don't (asked for Nov 28, 2026: "i wanted the data to match but they could be doing
 * different things").
 *
 * It is not workspace data. The worker remembers where the page was last left on this computer
 * (place-store.ts), and a page reads that only as it opens. Until 0.2.1 the three were saved in the
 * shared ping-plan as view.sheetId, view.span and view.scaleMs, so a change in one window moved
 * every other; a list saved then still says where a page opens until it has been left somewhere.
 */
export interface Place {
  /** The sheet open in the whole page. Absent, or a sheet that is gone, is the first sheet. A sheet's own window has none. */
  sheetId?: string;
  span: SpanId;
  /** The answer time at the top of the timeline, in ms. Absent is Auto: it fits the tallest bar on show. */
  scaleMs?: number;
  /**
   * How tall the timeline is, from its grip to the bottom, in px, as its grip was last dragged.
   * Absent is the size it always had. A window too short for it shows less (graph-fit.ts).
   */
  graphHeight?: number;
  /** The graph is hidden: the timeline shows only its grip and the line about the device. */
  graphHidden?: true;
  /**
   * The sheets of the panes after the first, left to right; the first pane shows `sheetId`. Absent
   * is one pane. Only the whole page has panes. Asked for Dec 6, 2026: "two sheets show up on the
   * cam combined page, and they have their own rows or panels? I have so much extra room on the
   * right side", then "let us add a pane, let them scroll independently".
   */
  panes?: string[];
  /** "right": the timeline is a pane of its own, right of the sheets ("put it in the right pane"). Absent is under them. */
  dock?: "right";
}

/** The most panes of sheets a window shows side by side. */
export const MOST_PANES = 4;
/** A sheet ID as a place keeps one. */
const isSheetId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 96;

/** Which window a place is for: "" for the whole page, a sheet's ID for that sheet's own window (`page.view`). */
export const PLACE_KEY_LIMIT = 128;

/** A place, with anything in it that isn't one left out; null if it doesn't say what time to show. */
export function readPlace(value: unknown): Place | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { sheetId, span, scaleMs, graphHeight, graphHidden, panes, dock } = value as Record<string, unknown>;
  const known = SPANS.find((item) => item.id === span);
  if (!known) return null;
  return {
    span: known.id,
    ...(isSheetId(sheetId) ? { sheetId } : {}),
    ...(typeof scaleMs === "number" && Number.isFinite(scaleMs) && scaleMs >= SCALE_MIN_MS && scaleMs <= SCALE_MAX_MS ? { scaleMs } : {}),
    ...(typeof graphHeight === "number" && Number.isFinite(graphHeight) && graphHeight >= GRAPH_HEIGHT_MIN && graphHeight <= GRAPH_HEIGHT_MAX ? { graphHeight: Math.round(graphHeight) } : {}),
    ...(graphHidden === true ? { graphHidden: true as const } : {}),
    ...readPanes(panes),
    ...(dock === "right" ? { dock: "right" as const } : {}),
  };
}

/** The panes after the first, as many as a window shows, each a sheet ID; nothing for one pane. */
function readPanes(value: unknown): { panes?: string[] } {
  const panes = Array.isArray(value) ? value.filter(isSheetId).slice(0, MOST_PANES - 1) : [];
  return panes.length ? { panes } : {};
}

/** Where a window opens: where the page was last left, or else where a list saved before 0.2.1 said. */
export function startingPlace(remembered: Place | null, document: PingDocument): Place {
  if (remembered) return { ...remembered };
  const { sheetId, span, scaleMs } = document.view;
  return readPlace({ sheetId, span, scaleMs }) ?? { span: "10m" };
}
