import { mountSpreadsheetViewport, type SpreadsheetViewportControls, type SpreadsheetViewportOptions } from '@hubble/module-sdk/spreadsheet-controls';

export interface SheetZoomOptions extends Omit<SpreadsheetViewportOptions, 'sheet' | 'onZoom' | 'zoomControl'> {
  /** The empty slot in the sheet's toolbar where Hubble draws its zoom control: −, the percentage (back to 100%) and +. */
  readonly zoomControl: HTMLElement;
  /** The grid was laid out at a new zoom, or put back at 100% when another tab took it. */
  onZoom(ratio: number, laid: number): void;
  onError(error: unknown): void;
}
/** Hubble's viewport mount. A check passes its own. */
export type MountViewport = (options: SpreadsheetViewportOptions) => Promise<SpreadsheetViewportControls>;

/**
 * Hubble's pan and zoom for one grid that draws one tab at a time. Hubble keeps a sheet's zoom on this Mac under the
 * sheet's name, as the Button Matrix keeps each of its sheets', so the grid is named after the tab it shows: when another
 * tab opens in it, Hubble's viewport is mounted again under that tab's name and lays the grid out at the zoom that tab was
 * left at, before it is drawn. The tab it showed keeps its own zoom. Hubble's control stays in `zoomControl` throughout.
 * The page draws no zoom of its own and keeps none: no buttons, no figure, nothing saved.
 *
 * Mounts never overlap: a mount and the dispose of the one before would both write the slot and the grid.
 */
export function sheetZoom(options: SheetZoomOptions, mount?: MountViewport) {
  const { onError, ...viewport } = options;
  let mounted: SpreadsheetViewportControls | undefined, name: string | undefined, gone = false;
  let queue: Promise<void> = Promise.resolve();
  async function swap(tab: string) {
    // A later tab was asked for meanwhile: its own turn mounts it.
    if (gone || name !== tab) return;
    if (mounted) { mounted.dispose(); mounted = undefined; viewport.onZoom(1, 1); }
    const made = mount ? await mount({ ...viewport, sheet: tab }) : await mountSpreadsheetViewport({ ...viewport, sheet: tab });
    if (gone) made.dispose(); else mounted = made;
  }
  return {
    /** Shows the zoom kept for `tab`, the open tab's name. Settles once Hubble's viewport is mounted under it. */
    show(tab: string): Promise<void> {
      if (gone || tab === name) return queue;
      name = tab;
      return queue = queue.then(() => swap(tab)).catch(onError);
    },
    /** The tab the zoom is kept under now. */
    get sheet() { return name; },
    /** The zoom shown: 1 until the viewport is mounted. */
    ratio: () => mounted?.ratio() ?? 1,
    dispose() { gone = true; mounted?.dispose(); mounted = undefined; },
  };
}
