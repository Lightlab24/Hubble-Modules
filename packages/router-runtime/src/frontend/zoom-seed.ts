import { seedSpreadsheetZoom } from "@hubble/module-sdk/spreadsheet-controls";
import { ROUTER_SHEET_NAMES } from "./sheet-viewport.js";

/**
 * The Router zoom an earlier version saved, as the first zoom of every sheet of the Router page
 * (owner decision 35; what is read and how it maps: ../router-zoom-seed.ts).
 *
 * The page is handed the seed with its settings and gives it to Hubble from its first script,
 * before any sheet mounts, with every name the page keeps a sheet's zoom under: the Matrix,
 * Destinations, a salvo's Matrix and sheet and the Names tab's three, shown in this opening or
 * not, in this window or a part's. Hubble keeps it for each of those that has no zoom of its own
 * kept on this Mac, as if the operator had left it there, so each opens at it as at any kept zoom
 * (from its first frame when Hubble has it, as a kept zoom does), now or in a later opening; a
 * sheet with a zoom of its own keeps it (`seedSpreadsheetZoom`, Hubble's page kit). Once Hubble
 * says it has kept the seed, the page asks the module to take the old zoom out of the workspace
 * (`taken`), so no later opening seeds again. When Hubble could not tell which sheets have a zoom
 * kept (HubDash did not answer in time) it keeps nothing, and the old zoom stays for the next
 * opening. The kept zoom is this Mac's: another Mac that opens the workspace after the old zoom
 * has gone opens each sheet at 100%.
 */
export async function offerRouterZoomSeed(
  ratio: unknown,
  taken: () => void,
): Promise<void> {
  if (typeof ratio !== "number" || !Number.isFinite(ratio) || ratio <= 0)
    return;
  let seeded: boolean;
  try {
    seeded = await seedSpreadsheetZoom({ sheets: ROUTER_SHEET_NAMES, ratio });
  } catch {
    // A Hubble without the page kit's seed: the old zoom stays where it is.
    return;
  }
  if (seeded) taken();
}
