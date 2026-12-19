import { colorFor, colorsOf, rowPaused, rulesOf, valueOf, type DeviceRow, type PingDocument } from "./model.js";
import type { DeviceState } from "./watch.js";

/**
 * What a device's Status cell says, and the colour of its Now answer time. The grid (ui-grid.ts)
 * draws them; they are worked out here, from the saved list and the worker's state alone.
 */

/** Paused: the page's own Pinging is off, or the device's lane's own switch is. */
export const devicePaused = (document: PingDocument, row: DeviceRow) => !document.settings.pinging || rowPaused(document, row);

/** Whether a device is pinged now: switched on, with an address, and not paused. */
export const devicePinged = (document: PingDocument, row: DeviceRow) =>
  valueOf(row, "enabled") === "TRUE" && valueOf(row, "host") !== "" && !devicePaused(document, row);

/** What Ping knows of a device: Not checked while it is off, has no address, or is paused. */
export function deviceState(document: PingDocument, row: DeviceRow, live: DeviceState | undefined): DeviceState {
  return devicePinged(document, row) ? (live ?? "not-checked") : "not-checked";
}

export interface DeviceStatus {
  /** The words in the cell. */
  readonly text: string;
  /** Hubble's dot before them; none for Offline, whose dot and words are Ping's own purple (owner decision 15). */
  readonly tone: "healthy" | "off" | null;
  /**
   * Ping's own look for the words, declared where it is drawn: Online in Hubble's healthy green and
   * bold, Offline in purple, a switched-off device's words dimmed. Null is Hubble's own look.
   */
  readonly own: "online" | "offline" | "off" | null;
}

/**
 * A device's Status. One that answers is Online, however long it took: how long is the Now
 * column's colour and the strip's bars, not a word of its own (the owner's choice, December 2026).
 * Slow stays a state for alerts and keys. A device whose lane or page is paused reads Paused, never
 * Offline, since nothing is asked of it.
 */
export function deviceStatus(document: PingDocument, row: DeviceRow, live: DeviceState | undefined): DeviceStatus {
  if (valueOf(row, "enabled") !== "TRUE") return { text: "Not checked", tone: "off", own: "off" };
  if (!valueOf(row, "host")) return { text: "No IP address", tone: "off", own: null };
  if (devicePaused(document, row)) return { text: "Paused", tone: "off", own: null };
  const state = deviceState(document, row, live);
  if (state === "offline") return { text: "Offline", tone: null, own: "offline" };
  if (state === "online" || state === "slow") return { text: "Online", tone: "healthy", own: "online" };
  return { text: "Not checked", tone: "off", own: null };
}

/**
 * The colour an answer time is written in: its bar's on the timeline and the strip, from the
 * Colors editor's times, or from the device's alert limit until there are any.
 */
export const answerColor = (document: PingDocument, row: DeviceRow, ms: number) =>
  colorFor(colorsOf(document.view.bands, rulesOf(row, document.settings).overMs), ms);
