/**
 * How tall the timeline under the device list is in one window.
 *
 * Its grip, like the one on HubDash's Variables panel, drags the timeline taller or shorter, and a
 * click on the grip (or Enter on it) hides the graph, leaving the grip and the line about the
 * device. Each window keeps its own size (place.ts). Asked for Dec 3, 2026: "need to be able to
 * hide and make the large network stat graph way smaller (drag it down like other things, also
 * when we make the main window and pop out window smaller it needs to scale stuff".
 *
 * A window too short for the size dragged to keeps the device list first: the graph gives way
 * until the list has its header and two rows on show, down to the graph's smallest, and in a
 * window too short even for that the graph folds to its line until the window is taller again.
 * A small graph drops its row of controls (colours, Scale, Clear history) and keeps the bars. The
 * window never changes the size that was dragged to.
 */

/** The canvas the timeline always had, before it could be resized: the size a window starts with. */
export const DEFAULT_CHART = 190;
/** The smallest the bars get: about a 26 px plot under the time axis. */
export const CHART_MIN = 56;
/** The row of controls under the bars shows only while the bars keep at least this much beside it. */
export const CHART_WITH_CONTROLS = 100;
/** A drag that ends this close to the folded height folds the graph. */
export const FOLD_SNAP = 12;
/** The keyboard's step on the grip, as on the Variables panel. */
export const KEY_STEP = 24;
/** The bounds a saved size is read within; a window clamps it further. */
export const GRAPH_HEIGHT_MIN = 40;
export const GRAPH_HEIGHT_MAX = 4000;

/** What the window has room for, measured on the page. */
export interface GraphRoom {
  /** The height the device list and the timeline share: the window less everything else on the page. */
  room: number;
  /** The timeline with its graph hidden: the grip, the line about the device and the space under it. */
  folded: number;
  /** The row of controls under the bars at this width, with the gap above it. */
  controls: number;
  /** The least of the device list kept on show: its header and two rows, or all of it if it is shorter. */
  listMin: number;
}

export interface GraphFit {
  /** How tall the timeline is drawn, grip to bottom. */
  height: number;
  /** The bars' canvas; 0 while folded. */
  chart: number;
  /** Whether the row of controls under the bars shows. */
  controls: boolean;
  /** Only the grip and the line about the device show. */
  folded: boolean;
  /** Folded because the window is too short, not because it was hidden. */
  squeezed: boolean;
  /** The shortest and tallest the grip can drag it to in this window. */
  min: number;
  max: number;
}

/** The timeline's size when it was never dragged: the canvas it always had, with its controls. */
export const defaultHeight = (room: GraphRoom) => room.folded + DEFAULT_CHART + room.controls;

/** How the timeline is drawn for the size dragged to (undefined is the default) in a window this size. */
export function fitGraph(wanted: number | undefined, hidden: boolean, room: GraphRoom): GraphFit {
  const min = room.folded + CHART_MIN;
  const max = Math.max(min, Math.floor(room.room - room.listMin));
  const folded = { height: room.folded, chart: 0, controls: false, folded: true, min, max };
  if (hidden) return { ...folded, squeezed: false };
  const height = Math.min(Math.max(wanted ?? defaultHeight(room), min), Math.floor(room.room - room.listMin));
  if (height < min) return { ...folded, squeezed: true };
  const controls = height - room.folded - room.controls >= CHART_WITH_CONTROLS;
  return { height, chart: height - room.folded - (controls ? room.controls : 0), controls, folded: false, squeezed: false, min, max };
}

/** Where a drag on the grip puts the timeline: a size, or folded once it is dragged down to its line. */
export function dragGraph(requested: number, room: GraphRoom): { hidden: true } | { hidden: false; height: number } {
  if (requested <= room.folded + FOLD_SNAP) return { hidden: true };
  const { min, max } = fitGraph(undefined, false, room);
  return { hidden: false, height: Math.round(Math.min(Math.max(requested, min), max)) };
}
