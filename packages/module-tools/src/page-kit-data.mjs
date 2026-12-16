// What the page kit is made of, for the validator (lint-page-kit.mjs).
//
// Written by scripts/sync-page-kit.mjs from the group manifests in Hubble
// (apps/hubble-desktop/src/renderer/module-page-kit/kN-*.kit.json): every mark, every mount,
// and each group's own checks. Do not edit: run the script when a manifest there changes.

/** The one feature a page requires for the whole kit. */
export const PAGE_KIT_FEATURE = "module-page-kit-v1";

/** The attribute that takes one element out of Hubble's look. Its value is the reason. */
export const PAGE_KIT_EXCEPTION = "data-hubble-own";

/**
 * Marks Hubble drew before the kit (module-buttons-v1, module-spreadsheet-cell-states-v1,
 * module-spreadsheet-lanes-v1). A page may use them without requiring the kit; on a Hubble
 * that has the kit their look wins all the same.
 */
export const PAGE_KIT_EARLIER_MARKS = [
  "data-hubble-button",
  "data-hubble-count",
  "data-hubble-row",
  "data-hubble-column",
  "data-hubble-lane",
  "data-hubble-frozen",
  "data-hubble-cell-read-only",
  "data-hubble-cell-identifies",
  "data-hubble-cell-not-sent",
  "data-hubble-cell-stale",
  "data-hubble-cell-attention",
  "data-hubble-cell-invalid",
  "data-hubble-cell-status",
  "data-hubble-cell-status-text",
  "data-hubble-spreadsheet-row",
  "data-hubble-spreadsheet-selected",
  "data-hubble-spreadsheet-active",
  "data-hubble-spreadsheet-fill-preview",
  "data-hubble-spreadsheet-caret",
];

/** Every mark of the kit: `data-hubble-<piece>` and `data-hubble-<piece>-<part>`. */
export const PAGE_KIT_MARKS = [
  // k1-foundation
  "data-hubble-key",
  "data-hubble-own",
  "data-hubble-live",
  "data-hubble-page-layout",
  "data-hubble-scrolls",
  "data-hubble-modal-open",
  // k2-strips
  "data-hubble-page-header",
  "data-hubble-page-header-icon",
  "data-hubble-page-header-words",
  "data-hubble-page-header-title",
  "data-hubble-page-header-version",
  "data-hubble-page-header-note",
  "data-hubble-page-header-status",
  "data-hubble-page-header-actions",
  "data-hubble-tabs",
  "data-hubble-tabs-row",
  "data-hubble-tabs-choice",
  "data-hubble-tab-fold",
  "data-hubble-strip",
  "data-hubble-divider",
  "data-hubble-spacer",
  "data-hubble-group",
  "data-hubble-label",
  "data-hubble-strip-text",
  "data-hubble-strip-title",
  "data-hubble-status",
  "data-hubble-tag",
  "data-hubble-spinner",
  "data-hubble-region",
  "data-hubble-region-content",
  "data-hubble-region-failed",
  "data-hubble-state",
  "data-hubble-state-card",
  "data-hubble-state-title",
  "data-hubble-state-body",
  "data-hubble-state-actions",
  "data-hubble-notice",
  "data-hubble-notice-title",
  "data-hubble-notice-body",
  "data-hubble-notice-list",
  "data-hubble-notice-actions",
  // k3-controls
  "data-hubble-field",
  "data-hubble-field-row",
  "data-hubble-field-label",
  "data-hubble-field-hint",
  "data-hubble-field-error",
  "data-hubble-field-box",
  "data-hubble-field-clear",
  "data-hubble-field-face",
  "data-hubble-field-described",
  "data-hubble-check",
  "data-hubble-radio",
  "data-hubble-choices",
  "data-hubble-choice",
  "data-hubble-choice-title",
  "data-hubble-choice-text",
  "data-hubble-badge",
  "data-hubble-link",
  "data-hubble-sort",
  "data-hubble-busy-name",
  "data-hubble-slider",
  // k4-overlays
  "data-hubble-veil",
  "data-hubble-dialog",
  "data-hubble-dialog-title",
  "data-hubble-dialog-text",
  "data-hubble-dialog-body",
  "data-hubble-dialog-error",
  "data-hubble-dialog-actions",
  "data-hubble-side-panel",
  "data-hubble-side-panel-dock",
  "data-hubble-side-panel-header",
  "data-hubble-side-panel-title",
  "data-hubble-side-panel-close",
  "data-hubble-side-panel-body",
  "data-hubble-side-panel-footer",
  "data-hubble-popover",
  "data-hubble-popover-title",
  "data-hubble-popover-text",
  "data-hubble-menu",
  "data-hubble-menu-label",
  "data-hubble-menu-separator",
  "data-hubble-menu-item",
  "data-hubble-menu-check",
  "data-hubble-menu-note",
  "data-hubble-menu-status",
  "data-hubble-menu-status-text",
  "data-hubble-menu-search",
  "data-hubble-menu-empty",
  "data-hubble-tip",
  "data-hubble-tip-bubble",
  // k5-sheet
  "data-hubble-sheet",
  "data-hubble-sheet-rows",
  "data-hubble-sheet-not-sent",
  "data-hubble-sheet-scroll",
  "data-hubble-sheet-scrolls",
  "data-hubble-sheet-opening",
  "data-hubble-row-number",
  "data-hubble-row-selects",
  "data-hubble-corner",
  "data-hubble-frozen",
  "data-hubble-pinned",
  "data-hubble-column-heading",
  "data-hubble-lane-header",
  "data-hubble-cell-empty",
  "data-hubble-cell-control",
  "data-hubble-cell-number",
  "data-hubble-cell-note",
  "data-hubble-cell-lines",
  "data-hubble-crosspoint",
  "data-hubble-crosspoint-name",
  "data-hubble-crosspoint-number",
  "data-hubble-crosspoint-mark",
  "data-hubble-row",
  "data-hubble-column",
  "data-hubble-lane",
  "data-hubble-cell-read-only",
  "data-hubble-cell-identifies",
  "data-hubble-cell-not-sent",
  "data-hubble-cell-stale",
  "data-hubble-cell-attention",
  "data-hubble-cell-invalid",
  "data-hubble-cell-status",
  "data-hubble-cell-status-text",
  "data-hubble-cell-sending",
  "data-hubble-cell-mixed",
  "data-hubble-cell-inherited",
  "data-hubble-cell-disabled",
  "data-hubble-cell-dropdown",
  "data-hubble-cell-blank",
  "data-hubble-spreadsheet-row",
  "data-hubble-spreadsheet-in-row",
  "data-hubble-spreadsheet-holds-control",
  "data-hubble-spreadsheet-selected",
  "data-hubble-spreadsheet-active",
  "data-hubble-spreadsheet-range",
  "data-hubble-spreadsheet-range-edge",
  "data-hubble-spreadsheet-range-after",
  "data-hubble-spreadsheet-range-edge-after",
  "data-hubble-spreadsheet-fill-preview",
  "data-hubble-spreadsheet-caret",
  "data-hubble-spreadsheet-covered",
  "data-hubble-spreadsheet-beside-active",
  "data-hubble-sheet-zoom",
  "data-hubble-sheet-zoom-step",
  "data-hubble-sheet-zoom-reset",
  "data-hubble-sheet-zoom-sync",
  "data-hubble-sheet-zoom-syncs",
  // k6-toast
  "data-hubble-toasts",
  "data-hubble-toast",
  "data-hubble-toast-arriving",
  "data-hubble-toast-fading",
  "data-hubble-toast-paused",
  "data-hubble-toast-message",
  "data-hubble-toast-head",
  "data-hubble-toast-title",
  "data-hubble-toast-count",
  "data-hubble-toast-unseen",
  "data-hubble-toast-detail",
  "data-hubble-toast-icon",
  "data-hubble-toast-actions",
  "data-hubble-toast-action",
  "data-hubble-toast-close",
  "data-hubble-toast-expand",
  "data-hubble-toast-glyph",
  "data-hubble-toast-more",
  "data-hubble-toast-list",
  "data-hubble-toast-row",
  "data-hubble-toast-row-title",
  "data-hubble-toast-row-note",
  "data-hubble-toast-timer",
  "data-hubble-toast-timer-line",
  "data-hubble-toast-veil",
  "data-hubble-toast-dialog",
  "data-hubble-toast-above",
  // k7-lists
  "data-hubble-list",
  "data-hubble-list-heading",
  "data-hubble-list-row",
  "data-hubble-list-number",
  "data-hubble-list-label",
  "data-hubble-list-note",
  "data-hubble-list-trail",
  "data-hubble-swatch",
  "data-hubble-table",
  "data-hubble-table-cell",
  "data-hubble-table-empty",
  "data-hubble-progress",
  // Hubble's builder, for every group
  "data-hubble-button",
  "data-hubble-count",
];

/** Marks only Hubble writes, on elements it creates. */
export const PAGE_KIT_DRAWN_MARKS = [
  "data-hubble-live",
  "data-hubble-page-layout",
  "data-hubble-modal-open",
  "data-hubble-field-clear",
  "data-hubble-field-face",
  "data-hubble-busy-name",
  "data-hubble-slider",
  "data-hubble-dialog",
  "data-hubble-dialog-title",
  "data-hubble-dialog-body",
  "data-hubble-dialog-error",
  "data-hubble-dialog-actions",
  "data-hubble-side-panel",
  "data-hubble-side-panel-header",
  "data-hubble-side-panel-title",
  "data-hubble-side-panel-close",
  "data-hubble-side-panel-body",
  "data-hubble-side-panel-footer",
  "data-hubble-menu-label",
  "data-hubble-menu-separator",
  "data-hubble-menu-item",
  "data-hubble-menu-check",
  "data-hubble-menu-note",
  "data-hubble-menu-status",
  "data-hubble-menu-status-text",
  "data-hubble-menu-search",
  "data-hubble-menu-empty",
  "data-hubble-sheet-zoom-step",
  "data-hubble-sheet-zoom-reset",
  "data-hubble-sheet-zoom-sync",
  "data-hubble-sheet-zoom-syncs",
  "data-hubble-toasts",
  "data-hubble-toast",
  "data-hubble-toast-arriving",
  "data-hubble-toast-fading",
  "data-hubble-toast-paused",
  "data-hubble-toast-message",
  "data-hubble-toast-head",
  "data-hubble-toast-title",
  "data-hubble-toast-count",
  "data-hubble-toast-unseen",
  "data-hubble-toast-detail",
  "data-hubble-toast-icon",
  "data-hubble-toast-actions",
  "data-hubble-toast-action",
  "data-hubble-toast-close",
  "data-hubble-toast-expand",
  "data-hubble-toast-glyph",
  "data-hubble-toast-more",
  "data-hubble-toast-list",
  "data-hubble-toast-row",
  "data-hubble-toast-row-title",
  "data-hubble-toast-row-note",
  "data-hubble-toast-timer",
  "data-hubble-toast-timer-line",
  "data-hubble-toast-veil",
  "data-hubble-toast-dialog",
];

/** Every function of `@hubble/module-sdk/page-kit`. */
export const PAGE_KIT_MOUNTS = [
  "attachPage",
  "mountDialog",
  "promptForm",
  "mountSidePanel",
  "mountPopover",
  "mountMenu",
  "mountColumnsMenu",
];

/**
 * The element under a mark whose look is Hubble's too, though it carries no mark: the cells
 * and rows of a table.
 */
export const PAGE_KIT_CHILD_PIECES = {
  "data-hubble-table": ["tr", "th", "td"],
};

/**
 * What a module decides on one mark besides `PAGE_KIT_PLACEMENT`, as the mark's manifest gives
 * it (`pagePlacement`): the overflow and heights of what a sheet scrolls in. Hubble's rules set
 * none of them there.
 */
export const PAGE_KIT_MARK_PLACEMENT = {
  "data-hubble-sheet-scroll": [
    "overflow",
    "overflow-x",
    "overflow-y",
    "overflow-block",
    "overflow-inline",
    "height",
    "min-height",
    "max-height",
    "block-size",
    "min-block-size",
    "max-block-size"
  ]
};

/** What a module decides for a piece. Every other property is Hubble's look. */
export const PAGE_KIT_PLACEMENT =
  /^(?:margin(?:-.+)?|position|inset(?:-.+)?|top|right|bottom|left|z-index|order|flex|flex-grow|flex-shrink|flex-basis|align-self|justify-self|grid-area|grid-column(?:-.+)?|grid-row(?:-.+)?|width|min-width|max-width|visibility)$/u;

/**
 * Each group's own checks, as its manifest's `validator` array gives them:
 * `{ group, code, level, files, pattern, message }`. `files` is extensions joined by `|`, and
 * `pattern` is the source of a regular expression tried on the text of each such file.
 * `scope: "project"` tries it on the file followed by every other source of the project.
 */
export const PAGE_KIT_GROUP_CHECKS = [
  {
    "group": "k1-foundation",
    "code": "kit-sets-hubble-name",
    "level": "error",
    "files": "css|html|ts|tsx|js|jsx",
    "pattern": "(?<![\\w-])--hubble-(?!(?:swatch|tag-swatch|frozen-left|sheet-pinned-top)\\s*:)[\\w-]+\\s*:(?!:)|setProperty\\(\\s*(?:['\"`]--hubble-(?!(?:swatch|tag-swatch|frozen-left|sheet-pinned-top)['\"`])|SHEET_PROPERTIES\\.)",
    "message": "a page reads Hubble's names (var(--hubble-text)) and never sets one, in a rule or with style.setProperty: only --hubble-swatch, --hubble-tag-swatch, --hubble-frozen-left and --hubble-sheet-pinned-top are a module's to set"
  },
  {
    "group": "k1-foundation",
    "code": "kit-registers-hubble-name",
    "level": "error",
    "files": "css|html|ts|tsx|js|jsx",
    "pattern": "@property\\s+--hubble-|registerProperty\\s*\\([^)]*?(?:--hubble-|SHEET_PROPERTIES\\.)|transition(?:-property|Property)?\\s*[:=]\\s*[\"'`]?[^;{}\"'`<>]*?(?<!var\\(\\s*)--hubble-",
    "message": "a page never registers or eases a Hubble name: Hubble registers --hubble-sheet-text-size as a length and draws a new size in the frame it is set, and a page's own @property, CSS.registerProperty or transition for a --hubble- name lets the page's rules change the sheet"
  },
  {
    "group": "k2-strips",
    "code": "kit-status-no-words",
    "level": "error",
    "files": "html|ts|tsx|js",
    "pattern": "<(?!(?=[^>]*\\baria-label=)(?=[^>]*\\bdata-tone=[\"']healthy[\"']))[^>]*\\bdata-hubble-status(?![\\w-])[^>]*>\\s*</",
    "message": "a status needs words beside its dot; only a healthy one may be a dot alone, with aria-label"
  },
  {
    "group": "k2-strips",
    "code": "kit-tab-count-label",
    "level": "warning",
    "files": "html|ts|tsx|js",
    "pattern": "<(?=[^>]*\\brole=[\"']tab[\"'])(?=[^>]*\\bdata-hubble-count=)(?![^>]*\\baria-label=)[^>]*>",
    "message": "a tab with a count needs aria-label that reads the words and the count, such as \"Presets, 12\""
  },
  {
    "group": "k2-strips",
    "code": "kit-tabs-choice-name",
    "level": "error",
    "files": "html|ts|tsx|js",
    "pattern": "<(?=[^>]*\\bdata-hubble-tabs-choice(?![\\w-]))(?![^>]*\\baria-label(?:ledby)?=)[^>]*>",
    "message": "a choice beside the view tabs needs aria-label that says what it chooses, such as \"Show as\"; it has no visible label"
  },
  {
    "group": "k2-strips",
    "code": "kit-tabs-choice-role",
    "level": "error",
    "files": "html|ts|tsx|js",
    "pattern": "<(?=[^>]*\\bdata-hubble-tabs-choice(?![\\w-]))(?![^>]*\\brole=[\"']radiogroup[\"'])[^>]*>",
    "message": "a choice beside the view tabs is role=\"radiogroup\", its buttons role=\"radio\" with aria-checked"
  },
  {
    "group": "k2-strips",
    "code": "kit-tag-no-words",
    "level": "error",
    "files": "html|ts|tsx|js",
    "pattern": "<[^>]*\\bdata-hubble-tag(?![\\w-])[^>]*>\\s*</",
    "message": "a tag needs words: a tone alone is a coloured shape that says nothing"
  },
  {
    "group": "k2-strips",
    "code": "kit-tag-pressable",
    "level": "error",
    "files": "html|ts|tsx|js",
    "pattern": "<(?:button|a)\\b[^>]*\\bdata-hubble-tag(?![\\w-])",
    "message": "a tag is not a button; put the tag inside a button that has data-hubble-button"
  },
  {
    "group": "k2-strips",
    "code": "kit-spinner-alone",
    "level": "warning",
    "files": "html|ts|tsx|js",
    "pattern": "<[^>]*\\bdata-hubble-spinner(?![\\w-])[^>]*>\\s*</[a-z0-9]+>\\s*</",
    "message": "a spinner needs words after it that say what is happening"
  },
  {
    "group": "k2-strips",
    "code": "kit-region-failed-mark",
    "level": "error",
    "files": "html|ts|tsx|js|jsx|css",
    "pattern": "data-hubble-region-failed(?![\\w-])",
    "message": "Hubble writes data-hubble-region-failed on a region while its failed state is in it, and stales the content from it: put data-hubble-state=\"failed\" straight in the region, and neither write nor style the mark"
  },
  {
    "group": "k3-controls",
    "code": "kit-own-checkbox",
    "level": "error",
    "files": "html|ts|tsx|js|jsx",
    "pattern": "<input\\b(?!(?:[^>\"'{]|\"[^\"]*\"|'[^']*'|\\{(?:[^{}]|\\{[^{}]*\\})*\\})*\\bdata-hubble-check\\b)(?!(?:[^>\"'{]|\"[^\"]*\"|'[^']*'|\\{(?:[^{}]|\\{[^{}]*\\})*\\})*\\brole=[\"']switch[\"'])(?:[^>\"'{]|\"[^\"]*\"|'[^']*'|\\{(?:[^{}]|\\{[^{}]*\\})*\\})*?\\btype=[\"']checkbox[\"']",
    "message": "a check box needs data-hubble-check, so Hubble draws it as its circle"
  },
  {
    "group": "k3-controls",
    "code": "kit-own-radio",
    "level": "error",
    "files": "html|ts|tsx|js|jsx",
    "pattern": "<input\\b(?!(?:[^>\"'{]|\"[^\"]*\"|'[^']*'|\\{(?:[^{}]|\\{[^{}]*\\})*\\})*\\bdata-hubble-radio\\b)(?:[^>\"'{]|\"[^\"]*\"|'[^']*'|\\{(?:[^{}]|\\{[^{}]*\\})*\\})*?\\btype=[\"']radio[\"']",
    "message": "a radio needs data-hubble-radio, so Hubble draws it as its circle; a choice that needs a sentence is a data-hubble-choice card around it"
  },
  {
    "group": "k3-controls",
    "code": "kit-icon-only-label",
    "level": "error",
    "files": "html|ts|tsx|js|jsx",
    "pattern": "<[a-zA-Z][\\w-]*\\b(?=[^>]*\\bdata-icon-only\\b)(?![^>]*\\baria-label(?:ledby)?=)[^>]*>",
    "message": "an icon-only button needs aria-label"
  },
  {
    "group": "k3-controls",
    "code": "kit-busy-loading",
    "level": "warning",
    "files": "html|ts|tsx|js|jsx",
    "pattern": "\\bdata-busy-verb=[\"'](?:Loading|Working|Busy|Please wait)[^\"']*[\"']",
    "message": "a busy button says what it is doing (\"Sending\", \"Adding\"), never \"Loading\""
  },
  {
    "group": "k3-controls",
    "code": "kit-own-spinner-in-button",
    "level": "warning",
    "files": "html|ts|tsx|js|jsx",
    "pattern": "<button\\b[^>]*\\bdata-hubble-button\\b[^>]*>\\s*<[a-z]+\\b[^>]*\\bdata-hubble-spinner\\b",
    "message": "Hubble draws a busy button's spinner: set aria-busy and data-busy-verb, and put no spinner in the button"
  },
  {
    "group": "k3-controls",
    "code": "kit-busy-no-verb",
    "level": "error",
    "files": "html|ts|tsx|js|jsx",
    "pattern": "<[a-zA-Z][\\w-]*\\b(?=[^>]*\\bdata-hubble-button\\b)(?=[^>]*\\baria-busy=)(?![^>]*\\bdata-busy-verb=)[^>]*>",
    "message": "a busy button needs data-busy-verb: busy is a spinner and a verb (\"Sending\"), not a spinner beside the resting label"
  },
  {
    "group": "k4-overlays",
    "code": "kit-own-dialog",
    "level": "error",
    "files": "html|ts|tsx|js",
    "pattern": "role\\s*=\\s*[\"'](?:alert)?dialog[\"']|<dialog\\b|\\.showModal\\(|setAttribute\\(\\s*[\"']role[\"']\\s*,\\s*[\"'](?:alert)?dialog[\"']",
    "message": "a page does not write its own dialog: use mountDialog, promptForm, mountPopover or confirm"
  },
  {
    "group": "k4-overlays",
    "code": "kit-own-menu",
    "level": "error",
    "files": "html|ts|tsx|js",
    "pattern": "role\\s*=\\s*[\"']menu[\"']|setAttribute\\(\\s*[\"']role[\"']\\s*,\\s*[\"']menu[\"']",
    "message": "a page does not write its own menu: use mountMenu"
  },
  {
    "group": "k4-overlays",
    "code": "kit-own-tooltip",
    "level": "error",
    "files": "html|ts|tsx|js",
    "pattern": "role\\s*=\\s*[\"']tooltip[\"']|setAttribute\\(\\s*[\"']role[\"']\\s*,\\s*[\"']tooltip[\"']",
    "message": "a page does not write its own tooltip: put the words in data-hubble-tip"
  },
  {
    "group": "k4-overlays",
    "code": "kit-title-hint",
    "level": "warning",
    "files": "html|ts|tsx|js",
    "pattern": "<(?!iframe\\b)[a-z][^>]*\\stitle\\s*=",
    "message": "a title attribute shows the system's hint after a second: use data-hubble-tip for Hubble's"
  },
  {
    "group": "k4-overlays",
    "code": "kit-drawn-overlay-mark",
    "level": "error",
    "files": "html|ts|tsx|js|css",
    "pattern": "data-hubble-(?:veil|dialog(?!-text)|side-panel|menu|popover(?!-title|-text)|tip-bubble)",
    "message": "Hubble writes this mark on what a mount draws: ask for the piece with its mount function. A page itself writes only data-hubble-tip, data-hubble-popover-title, data-hubble-popover-text and data-hubble-dialog-text. A popover's width is mountPopover's width, minWidth and maxWidth, and a dialog's is its size: 'wide'"
  },
  {
    "group": "k5-sheet",
    "code": "kit-sheet-own-editor",
    "level": "error",
    "files": "css|html|ts|tsx|js",
    "pattern": "#6aa9ff|\\.cell-editor\\b|\\[data-cell-editor\\]",
    "message": "a sheet's cell editor is Hubble's: mount the sheet controls with cellEditor and delete the page's own editor and its CSS"
  },
  {
    "group": "k5-sheet",
    "code": "kit-sheet-editor-class",
    "level": "error",
    "files": "css|html|ts|tsx|js|jsx",
    "pattern": "hubble-spreadsheet-cell-editor|data-hubble-cell-editor",
    "message": "Hubble's cell editors (the text editor, the choice list and the colour editor) are not a page's to find or style by their class or attribute: learn when one opens and closes, on which cell, which one and over what, from onEditStart and onEditEnd, ask controls.editing(), and open a cell with controls.editCell(address)"
  },
  {
    "group": "k5-sheet",
    "code": "kit-sheet-synthetic-key",
    "level": "error",
    "files": "html|ts|tsx|js|jsx",
    "pattern": "KeyboardEvent\\(\\s*['\"`]keydown['\"`]\\s*,\\s*\\{[^}]*\\bkey\\s*:\\s*['\"`]F2['\"`]",
    "message": "a page opens a cell with controls.editCell(address), not with a made-up F2 key sent to the grid"
  },
  {
    "group": "k5-sheet",
    "code": "kit-sheet-own-lane-header",
    "level": "warning",
    "files": "css|html",
    "pattern": "(?<![\\w-])(?:min-|max-)?height\\s*:\\s*var\\(\\s*--hubble-lane-header-height\\s*\\)",
    "message": "a heading cell sized to the lane header by the page: mark it data-hubble-lane-header and delete the rule. Hubble draws it a lane header high at every text size, on the lane's plane, with its name in the lane header's words, and a cell that holds Hubble's own lane header with no room of its own"
  },
  {
    "group": "k5-sheet",
    "code": "kit-sheet-not-marked",
    "level": "error",
    "files": "html|ts|tsx|js|jsx",
    "pattern": "<(?:table\\b|[a-z][\\w-]*\\b(?=(?:=>|[^>])*?\\brole\\s*=\\s*\\{?\\s*[\"'`]grid[\"'`]))(?!(?:=>|[^>])*?\\bdata-hubble-(?:sheet|table|own)(?![\\w-]))",
    "message": "a table or grid a page writes carries its mark on its own tag, so Hubble draws it: data-hubble-sheet on a sheet, data-hubble-table on a table that is read, or data-hubble-own with the reason it is the page's own"
  },
  {
    "group": "k5-sheet",
    "code": "kit-sheet-cell-look",
    "level": "error",
    "files": "css",
    "pattern": "\\[data-hubble-(?:row|column|lane-header|cell-[a-z-]+|crosspoint(?:-[a-z]+)?|spreadsheet-[a-z-]+)[^\\]]*\\][^{,]*\\{[^}]*\\b(?:color|background|outline|border|font|padding|height|opacity)\\s*:",
    "message": "a cell's look is Hubble's: module CSS for cells is column widths only"
  },
  {
    "group": "k5-sheet",
    "code": "kit-sheet-text-size",
    "level": "error",
    "files": "css",
    "pattern": "\\[data-hubble-(?:sheet|row-number|corner|column-heading|lane-header)(?:[~|^$*]?=[^\\]]*)?\\](?:[^{,\\s>+~]*|[^{,]*[\\s>](?:tr|td|th)\\b[^{,\\s>+~]*)\\s*\\{[^}]*(?<![\\w-])(?:font|font-size|line-height|height|zoom|scale)\\s*:",
    "message": "a sheet's text size and row height are Hubble's: give the page's size with controls.setTextSize or the toolbar's sheet, and write no font, line-height, height, zoom or scale rule for the sheet, its headings, its lane headers, its row numbers or its rows"
  },
  {
    "group": "k5-sheet",
    "code": "kit-sheet-scaled",
    "level": "error",
    "files": "css|html",
    "pattern": "(?<![\\w.-])zoom\\s*:\\s*(?:[\\d.]+|var\\(|calc\\()",
    "message": "a page does not zoom its sheet or anything else: Hubble draws the sheet's text size and row height from controls.setTextSize or the toolbar's sheet, and Hubble owns zoom (Cmd +/-, and the sheet's pinch)"
  },
  {
    "group": "k5-sheet",
    "code": "kit-sheet-scaled-code",
    "level": "error",
    "files": "html|ts|tsx|js|jsx",
    "pattern": "\\.style\\.zoom\\s*=(?!=)|setProperty\\(\\s*['\"`]zoom['\"`]",
    "message": "a page's code does not zoom its sheet or anything else (style.zoom, setProperty('zoom')): Hubble draws the sheet's text size and row height from controls.setTextSize or the toolbar's sheet, and Hubble owns zoom (Cmd +/-, and the sheet's pinch)"
  },
  {
    "group": "k5-sheet",
    "code": "kit-sheet-fixed-text",
    "level": "warning",
    "files": "css|html|ts|tsx|js|jsx",
    "pattern": "--hubble-sheet-(?:cell-text-size|field-name-size)(?![\\w-])",
    "message": "these names are Hubble's own 12px sheet text, and a sheet's text follows its text size: read controls.metrics() (textSize, fieldNameSize) where text is measured or laid out, and for CSS set a property of your own from them"
  },
  {
    "group": "k5-sheet",
    "code": "kit-sheet-tools-frame",
    "level": "warning",
    "files": "css|ts|tsx|js",
    "pattern": "\\.hubble-spreadsheet-workbook-tools\\b",
    "message": "the toolbar's tools sit in a toolbar strip as Hubble draws them, with no frame to take off: delete the rule for Hubble's own class"
  },
  {
    "group": "k5-sheet",
    "code": "kit-sheet-own-choice-list",
    "level": "warning",
    "files": "html|ts|tsx|js|jsx",
    "pattern": "setAttribute\\(\\s*['\"`](?:role|aria-haspopup)['\"`]\\s*,\\s*['\"`]listbox['\"`]|aria-haspopup=\\\\?['\"]listbox",
    "message": "a list the page opens itself: a cell's choices open Hubble's list (choices for one, kind 'multi-choice' for several at once, picked with check circles and reported as they are made), and anywhere else a menu (mountMenu, whose checked items leave it open for the next)"
  },
  {
    "group": "k5-sheet",
    "code": "kit-sheet-not-sent-fill",
    "level": "warning",
    "files": "css",
    "pattern": "(?:\\btd\\b|\\[data-hubble-row\\b)[^{}]*\\{[^}]*\\bbackground(?:-color)?\\s*:[^;}]*--hubble-not-sent-fill",
    "message": "Not sent in a cell is Hubble's: return notSent from getCell and leave the cell's fill alone. Hubble draws the tag over the row's tint, the selected row's too, and fits it to a cell too narrow for it; a fill of the page's own is covered by the selected row's tint"
  },
  {
    "group": "k5-sheet",
    "code": "kit-sheet-empty-dash",
    "level": "warning",
    "files": "html|ts|tsx|js",
    "pattern": ">\\s*[\\u2013\\u2014-]\\s*</(?:td|span)>",
    "message": "an empty value is <span data-hubble-cell-empty></span>, not a dash the page writes"
  },
  {
    "group": "k5-sheet",
    "code": "kit-sheet-zoom-not-kept",
    "level": "warning",
    "files": "ts|tsx|js|jsx",
    "pattern": "mountSpreadsheetViewport\\((?![\\s\\S]{0,1200}?\\bsheet\\s*:)",
    "message": "a sheet's zoom is kept only when the sheet has a name: pass `sheet` to mountSpreadsheetViewport, one name a sheet and a name per tab, and Hubble opens it at the zoom it was left at"
  },
  {
    "group": "k5-sheet",
    "code": "kit-sheet-own-zoom",
    "level": "warning",
    "files": "html|ts|tsx|js|jsx",
    "pattern": "['\"`](?:Zoom in|Zoom out|Reset zoom|Zoom to 100%)['\"`]",
    "message": "a sheet's zoom control is Hubble's (decision 17): pass an empty slot as zoomControl to mountSpreadsheetViewport, and delete the page's own zoom buttons, zoom figure and zoom saving"
  },
  {
    "group": "k5-sheet",
    "code": "kit-sheet-zoom-in-footer",
    "level": "warning",
    "files": "html|ts|tsx|js|jsx",
    "pattern": "data-hubble-strip\\s*=\\s*\\{?\\s*\\\\?[\"'`]footer\\\\?[\"'`](?:(?!data-hubble-strip\\s*=|</footer\\b)[\\s\\S]){0,3000}?\\bdata-hubble-sheet-zoom(?![\\w-])",
    "message": "Hubble's zoom control is one of the toolbar's controls, 26px as they are, and a footer strip holds the page's quiet words: give mountSpreadsheetViewport a zoomControl slot in the sheet's toolbar. Seen only where the slot carries data-hubble-sheet-zoom in markup"
  },
  {
    "group": "k5-sheet",
    "code": "kit-sheet-synthetic-pinch",
    "level": "error",
    "files": "html|ts|tsx|js|jsx",
    "pattern": "new\\s+(?:WheelEvent\\(\\s*['\"`]wheel['\"`]\\s*,\\s*\\{[^}]*\\bctrlKey\\s*:\\s*true|Event\\(\\s*['\"`]gesture(?:start|change|end)['\"`])",
    "message": "a page zooms its sheet with the viewport's zoomTo, zoomBy and reset, not with a made-up pinch: a made-up pinch draws a picture, lays the grid out twice and is sharp only after it rests"
  },
  {
    "group": "k6-toast",
    "code": "kit-own-toast",
    "level": "error",
    "files": "html|ts|tsx|js|css",
    "pattern": "data-hubble-toast(?!-above)",
    "message": "Hubble draws toasts: call showToast instead of writing a data-hubble-toast mark or styling one"
  },
  {
    "group": "k6-toast",
    "code": "kit-toast-placement",
    "level": "error",
    "files": "html|ts|tsx|js|jsx|css",
    "pattern": "\\.hubble-toasts\\b|\\[data-hubble-controls-layer\\]",
    "message": "Hubble places its toasts and keeps them above the strip at the page's bottom edge by itself: put the bottom bar in a data-hubble-strip, or mark it data-hubble-toast-above, and write no rule for Hubble's toast column"
  },
  {
    "group": "k6-toast",
    "code": "kit-own-alert",
    "level": "warning",
    "files": "html|ts|tsx|js",
    "pattern": "role=[\"']alert[\"']",
    "message": "a hand-written alert: Hubble draws these. A refused value is the cell's invalid or the field's aria-invalid, with no toast; something that lasts is a notice from the page kit; showToast({ kind: 'failure' }) is only for what the operator asked for that did not happen (a save that failed, a device that refused, a file that could not be read)"
  },
  {
    "group": "k7-lists",
    "code": "kit-zoom-keys",
    "level": "warning",
    "files": "html|ts|tsx|js|mjs",
    "pattern": "(?:metaKey|ctrlKey)[^;\\n]{0,160}(?:['\"`](?:[=+\\-_0]|Equal|Minus|Digit0|NumpadAdd|NumpadSubtract)['\"`])|(?:['\"`](?:[=+\\-_0]|Equal|Minus|Digit0|NumpadAdd|NumpadSubtract)['\"`])[^;\\n]{0,160}(?:metaKey|ctrlKey)",
    "message": "Hubble zooms every module page on Command-Plus, Command-Minus and Command-0, and the page never receives those keys. Remove the handler."
  },
  {
    "group": "k7-lists",
    "code": "kit-own-progress",
    "level": "warning",
    "files": "html|ts|tsx|js|mjs",
    "pattern": "role=[\"']progressbar[\"']",
    "message": "Use <progress data-hubble-progress> in place of a hand-made progress bar."
  },
  {
    "group": "k7-lists",
    "code": "kit-table-not-table",
    "level": "error",
    "files": "html|ts|tsx|js|mjs",
    "pattern": "<(?!table\\b)[a-z][\\w-]*\\b[^>]*\\sdata-hubble-table(?=[\\s=>])",
    "message": "data-hubble-table goes on a <table>. Rows that are not a table are a list: data-hubble-list."
  },
  {
    "group": "k7-lists",
    "code": "kit-progress-not-progress",
    "level": "error",
    "files": "html|ts|tsx|js|mjs",
    "pattern": "<(?!progress\\b)[a-z][\\w-]*\\b[^>]*\\sdata-hubble-progress(?=[\\s=>])",
    "message": "data-hubble-progress goes on a <progress> element, which carries the value and the role."
  }
];
