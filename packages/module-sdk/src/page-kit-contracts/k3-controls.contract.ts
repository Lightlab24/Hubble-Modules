/**
 * The page kit's controls (K3), as a module sees them. Nothing here imports from the app, so the
 * public SDK copies the file as it is.
 *
 * Most of K3 is marks a page writes on its own fields, check boxes and buttons (the group's
 * manifest lists them). The marks here are Hubble's own: it writes them on a control it draws
 * itself, so a page can find that control without reading Hubble's class names, which are
 * Hubble's to change.
 */

/** Marks Hubble writes on the controls it draws. A page reads them and writes none of them. */
export const CONTROL_ATTRIBUTES = {
  /**
   * On the part of a slider Hubble draws (`mountSliderControls`) that a press or a drag moves:
   * its track and its thumb, without the name and the value above them. A page that has to know
   * whether a press landed on the slider, to keep its sheet from taking the press as one on the
   * cell for example, asks `target.closest('[data-hubble-slider]')`. It styles nothing by it:
   * the slider's look is Hubble's.
   */
  slider: 'data-hubble-slider',
} as const
