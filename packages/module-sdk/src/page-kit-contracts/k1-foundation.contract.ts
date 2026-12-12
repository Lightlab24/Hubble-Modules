/**
 * The page kit's foundation, as a module sees it (module-page-kit-v1). This file imports
 * nothing, so the public SDK copies it as it is.
 */

/** The feature a page requires for the whole kit. */
export const MODULE_PAGE_KIT_FEATURE = 'module-page-kit-v1'

/**
 * Where a page is too narrow for its view tabs and the choice beside them. A view tab marked
 * `data-hubble-tab-fold` leaves the row while this matches, and `attachPage` writes
 * `data-hubble-tabs-folded` on the page's root meanwhile. A page lists each such view in its
 * header's More menu while it matches: `matchMedia(TABS_FOLD_QUERY).matches`, read as the menu
 * opens. 480px, so a router's two groups fit on one line at 420px.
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
