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

/**
 * Where a module's page sits in HubDash, which decides whether a pan past its end goes on to
 * what is round its frame. `full-page`: the page fills HubDash's content area, which never
 * scrolls round it, so the page's root holds every pan. `sections`: the page is one of a page's
 * sections, in a HubDash page that scrolls, so its root hands on a pan it cannot take and the
 * operator's scroll moves HubDash's page once the module's own content ends. `attachPage` asks
 * HubDash and writes the answer on the document's root element as `data-hubble-page-layout`; a
 * page never writes it. A page that hears no answer (a preview that does not stand in for
 * HubDash here) gets neither, and its root does what the browser does.
 *
 * While a kit modal is open (a dialog, a confirmation, a form, a failure list opened larger, or a
 * page's own modal on `queueModal`), on any page and whatever the answer, Hubble writes
 * `data-hubble-modal-open` on the document's root element and the root holds every pan, and a
 * wheel or a scroll key that nothing under the modal takes is cancelled, so the page's own
 * document does not scroll behind the modal either. A page never writes the mark.
 *
 * Every kit list and region (`data-hubble-list`, `data-hubble-region`,
 * `data-hubble-region-content`), Hubble's side panel body and a dialog's veil hold a pan in the
 * ways they scroll in now and in no other, as a sheet's box does: Hubble writes those ways on
 * each as `data-hubble-scrolls` (`x`, `y`, `x y` or nothing) and reads them again as it grows,
 * shrinks or changes. A box of the page's own that scrolls, such as a list in a form that
 * scrolls, is a region: the page marks it `data-hubble-region` and it is held the same way. A page
 * writes no `overscroll-behavior` for its root, for any of these or for a box of its own: `contain`
 * holds a pan both ways, even where the box has nothing to scroll, and so holds still what is
 * round it.
 */
export type PageLayout = 'full-page' | 'sections'

/**
 * The question `attachPage` asks HubDash about where the page sits: `{ type, read: true }` posted
 * to the parent with one port, answered on the port with `{ layout }` (`PageLayout`). Modules
 * neither send nor answer it; a preview that stands in for HubDash answers it as HubDash does.
 */
export const PAGE_LAYOUT_MESSAGE = 'hubble.module.page-layout.v1'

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
