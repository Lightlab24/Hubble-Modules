/**
 * The page kit's foundation, as a module sees it (module-page-kit-v1). This file imports
 * nothing, so the public SDK copies it as it is.
 */

/** The feature a page requires for the whole kit. */
export const MODULE_PAGE_KIT_FEATURE = 'module-page-kit-v1'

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
