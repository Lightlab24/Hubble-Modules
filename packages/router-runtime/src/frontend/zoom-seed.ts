import type { SpreadsheetViewportControls } from "@hubble/module-sdk/spreadsheet-controls";

/**
 * The Router zoom an earlier version saved, as the first zoom of each sheet this page shows
 * (owner decision 35; what is read and how it maps: ../router-zoom-seed.ts).
 *
 * The page is handed the seed with its settings. Each sheet whose viewport mounts while the page
 * is open has one chance at it: a sheet with no zoom of its own kept on this Mac opens at the
 * seed, which Hubble then keeps as its zoom; a sheet with one keeps it. The first sheet to have
 * its chance tells the module, which takes the old zoom out of the workspace, so no later opening
 * of the page seeds again. The page keeps the seed for its other sheets while it stays open, but
 * a sheet first shown after that opens at 100%. A sheet shown again, after it was put back to
 * 100%, is not seeded twice.
 *
 * Whether a sheet has a zoom of its own shows only once Hubble has it: Hubble lays a kept zoom
 * out in the frame after HubDash answers, and keeps none at 100%, so a sheet still at 100% then
 * has none. Hubble asks HubDash when its sheet runtime loads, before the page's first sheet
 * mounts, and goes on without an answer after `KEPT_ZOOM_ANSWER_MS`. A sheet mounted before then
 * that is still at 100% could be waiting for the answer, so it is given the seed only when that
 * time has passed since the page's first sheet mounted (about 0.4s at 100% first, once); a sheet
 * mounted after it has its chance in its first frame, when Hubble lays out a kept zoom, so it is
 * drawn at the seed from its first frame. In a Router preview the answer came 15 to 25ms after
 * the first sheet mounted, so a seed in that sheet's first frame put 125% over a sheet kept at
 * 150%.
 */
export const KEPT_ZOOM_ANSWER_MS = 400;

interface Seed {
  readonly ratio: number;
  readonly taken: () => void;
}

let seed: Seed | null = null;
/** The sheets that have had their chance at the seed in this page. */
const offered = new Set<string>();
/** When the page's first sheet mounted: Hubble has its kept zooms by this plus the answer time. */
let firstMount: number | null = null;

/**
 * Hands the page the seed from its settings (`zoomSeed`: a ratio, or null when the document has
 * no old zoom). `taken` asks the module to take the old zoom out, and is called once at most.
 */
export function offerRouterZoomSeed(
  ratio: unknown,
  taken: () => void,
): void {
  if (seed !== null) return;
  if (typeof ratio !== "number" || !Number.isFinite(ratio) || ratio <= 0)
    return;
  let called = false;
  seed = {
    ratio,
    taken: () => {
      if (called) return;
      called = true;
      taken();
    },
  };
}

/**
 * Gives a sheet just mounted its chance at the seed. Call it with the viewport's controls as
 * soon as `mountSpreadsheetViewport` gives them. Returns a function that cancels the chance, for
 * a sheet taken away first (the sheet keeps its chance for when it is shown again).
 */
export function seedSheetZoom(
  sheet: string,
  controls: Pick<SpreadsheetViewportControls, "ratio" | "zoomTo">,
): () => void {
  const current = seed;
  if (current === null || offered.has(sheet)) return () => {};
  firstMount ??= Date.now();
  const answered = firstMount + KEPT_ZOOM_ANSWER_MS;
  let frame: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // In a frame: Hubble asked for its own frame when it had the kept zoom, before this one did.
  const decide = () => {
    frame = undefined;
    if (offered.has(sheet)) return;
    const left = answered - Date.now();
    if (controls.ratio() === 1 && left > 0) {
      timer = setTimeout(() => {
        timer = undefined;
        frame = requestAnimationFrame(decide);
      }, left);
      return;
    }
    offered.add(sheet);
    if (current.ratio !== 1 && controls.ratio() === 1)
      controls.zoomTo(current.ratio, { anchor: { x: 0, y: 0 } });
    current.taken();
  };
  frame = requestAnimationFrame(decide);
  return () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    if (timer !== undefined) clearTimeout(timer);
  };
}

/** For tests: a page that has just opened. */
export function forgetRouterZoomSeed(): void {
  seed = null;
  offered.clear();
  firstMount = null;
}
