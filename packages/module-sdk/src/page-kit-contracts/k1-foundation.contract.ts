/**
 * The page kit's foundation, as a module sees it (module-page-kit-v1). This file imports
 * nothing, so the public SDK copies it as it is.
 */

/** The feature a page requires for the whole kit. */
export const MODULE_PAGE_KIT_FEATURE = 'module-page-kit-v1'

/**
 * Where a page is always too narrow for its view tabs and the choice beside them: 480px, so a
 * router's two groups fit on one line at 420px. A view tab marked `data-hubble-tab-fold` leaves
 * the row while this matches, and also, at any width, while the row has no room for everything
 * it shows (a page with many views). `attachPage` writes `data-hubble-tabs-folded` on the page's
 * root while the marked tabs are out, and that attribute is what a page reads: it lists each
 * such view in its header's More menu while the root has it, read as the menu opens. Reading
 * this query instead misses a row folded for room.
 */
export const TABS_FOLD_QUERY = '(max-width: 480px)'

export interface AttachPageOptions {
  /** The element the page draws in. Everything Hubble watches is inside it. */
  readonly root: HTMLElement
}

export interface AttachedPage {
  /** Stops watching the page. Call it when the page is taken down. */
  dispose(): void
}

/** Something Hubble does for a whole page. It returns what undoes it. Modules call none. */
export type PageBehavior = (root: HTMLElement) => () => void
