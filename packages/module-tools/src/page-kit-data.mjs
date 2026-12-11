// What the page kit is made of, for the validator (lint-page-kit.mjs).
//
// This file is data. It is the union of the group manifests in Hubble
// (apps/hubble-desktop/src/renderer/module-page-kit/kN-*.kit.json): every mark, every mount,
// and each group's own checks. Replace it whenever a manifest there changes.

/** The one feature a page requires for the whole kit. */
export const PAGE_KIT_FEATURE = "module-page-kit-v1";

/** The attribute that takes one element out of Hubble's look. Its value is the reason. */
export const PAGE_KIT_EXCEPTION = "data-hubble-own";

/**
 * Marks Hubble drew before the kit (module-buttons-v1). A page may use them without requiring
 * the kit; on a Hubble that has the kit their look wins all the same.
 */
export const PAGE_KIT_EARLIER_MARKS = ["data-hubble-button", "data-hubble-count"];

/** Every mark of the kit: `data-hubble-<piece>` and `data-hubble-<piece>-<part>`. */
export const PAGE_KIT_MARKS = [
  // k1-foundation
  "data-hubble-key",
  "data-hubble-own",
  "data-hubble-live",
  // k2-strips
  "data-hubble-page-header",
  "data-hubble-page-header-icon",
  "data-hubble-page-header-title",
  "data-hubble-page-header-version",
  "data-hubble-page-header-note",
  "data-hubble-page-header-status",
  "data-hubble-page-header-actions",
  "data-hubble-tabs",
  "data-hubble-strip",
  "data-hubble-strip-title",
  "data-hubble-divider",
  "data-hubble-spacer",
  "data-hubble-group",
  "data-hubble-label",
  "data-hubble-status",
  "data-hubble-tag",
  "data-hubble-spinner",
  "data-hubble-state",
  "data-hubble-state-title",
  "data-hubble-state-body",
  "data-hubble-state-actions",
  "data-hubble-notice",
  // k3-controls
  "data-hubble-field",
  "data-hubble-field-row",
  "data-hubble-field-label",
  "data-hubble-field-hint",
  "data-hubble-field-error",
  "data-hubble-check",
  "data-hubble-badge",
  "data-hubble-link",
  "data-hubble-sort",
  // k4-overlays
  "data-hubble-dialog",
  "data-hubble-side-panel",
  "data-hubble-popover",
  "data-hubble-menu",
  "data-hubble-menu-item",
  "data-hubble-tip",
  "data-hubble-veil",
  // k5-sheet
  "data-hubble-sheet",
  "data-hubble-row-number",
  "data-hubble-corner",
  "data-hubble-frozen",
  "data-hubble-pinned",
  "data-hubble-column-heading",
  "data-hubble-cell-empty",
  // k7-lists
  "data-hubble-list",
  "data-hubble-list-row",
  "data-hubble-list-heading",
  "data-hubble-swatch",
  "data-hubble-table",
  "data-hubble-progress",
  ...PAGE_KIT_EARLIER_MARKS,
];

/** Every function of `@hubble/module-sdk/page-kit`. */
export const PAGE_KIT_MOUNTS = [
  "attachPage",
  "mountDialog",
  "promptForm",
  "mountSidePanel",
  "mountPopover",
  "mountMenu",
];

/** What a module decides for a piece. Every other property is Hubble's look. */
export const PAGE_KIT_PLACEMENT =
  /^(?:margin(?:-.+)?|position|inset(?:-.+)?|top|right|bottom|left|z-index|order|flex|flex-grow|flex-shrink|flex-basis|align-self|justify-self|grid-area|grid-column(?:-.+)?|grid-row(?:-.+)?|width|min-width|max-width|visibility)$/u;

/**
 * Each group's own checks, as its manifest's `validator` array gives them:
 * `{ code, level, files, pattern, message }`. `files` is extensions joined by `|`, and
 * `pattern` is the source of a regular expression tried on each line.
 */
export const PAGE_KIT_GROUP_CHECKS = [];
