/**
 * Every host feature a Hubble can advertise to a module, what requiring it gives the
 * module, and the first Hubble release that had it.
 *
 * A module names the features it needs in `host.requiredFeatures`; a Hubble without one
 * refuses the package instead of running it wrongly. This list is the one place that says
 * what each name means. `skills/hubble-module-author/references/host-features.md` is
 * generated from it, and tests in both repositories fail when Hubble advertises a feature
 * that is missing here.
 */

export type ModuleHostFeatureArea =
  | "core"
  | "settings"
  | "matrix"
  | "feedback"
  | "pages"
  | "controls"
  | "spreadsheet"
  | "tables"
  | "data"
  | "operator"
  | "native"
  | "peers";

export interface ModuleHostFeatureInfo {
  readonly id: string;
  /**
   * The first Hubble release that advertises it. A version with `-beta` means no stable
   * release has it yet. Features dated 2.0.15 arrived at or before that release.
   */
  readonly since: string;
  readonly area: ModuleHostFeatureArea;
  /** What a module gets by requiring it, in one line. */
  readonly summary: string;
  /** The file under the skill's `references/` that explains it. */
  readonly reference: string;
}

/** Headings for each area, in the order the reference lists them. */
export const MODULE_HOST_FEATURE_AREAS: ReadonlyArray<
  readonly [ModuleHostFeatureArea, string]
> = [
  ["core", "Lifecycle and host services"],
  ["settings", "Settings and fields"],
  ["matrix", "Button Matrix columns"],
  ["feedback", "Button Matrix feedback"],
  ["pages", "Module pages"],
  ["controls", "Controls in a page"],
  ["spreadsheet", "Spreadsheet controls in a page"],
  ["tables", "Tables Hubble draws"],
  ["data", "Documents, datasets and helpers"],
  ["operator", "Dialogs and alerts"],
  ["native", "Keyboard and application menus"],
  ["peers", "Working with other modules"],
];

const feature = (
  id: string,
  since: string,
  area: ModuleHostFeatureArea,
  reference: string,
  summary: string,
): ModuleHostFeatureInfo => ({ id, since, area, summary, reference });

export const MODULE_HOST_FEATURE_CATALOG: readonly ModuleHostFeatureInfo[] = [
  // Lifecycle and host services
  feature(
    "host-services-v1",
    "2.0.0",
    "core",
    "contract.md",
    "The first host services, called by name. Older modules require it; a new module uses host-service-registry-v1.",
  ),
  feature(
    "module-host-features-v1",
    "2.4.0-beta.14",
    "core",
    "contract.md",
    "A running module can read this Hubble's feature list, and use a feature it does not require only where it exists.",
  ),
  feature(
    "host-service-registry-v1",
    "2.0.15",
    "core",
    "contract.md",
    "Typed, versioned host services, granted per scope and called with context.services.request.",
  ),
  feature(
    "module-auto-updates-v1",
    "2.0.0",
    "core",
    "workflows.md",
    "The operator can let Hubble install a module's newer releases when it starts. A module declares nothing for it.",
  ),
  feature(
    "module-button-press-v1",
    "2.4.0-beta.14",
    "core",
    "matrix.md",
    "The buttons service: a module presses a button that holds one of its own Matrix cells, as a Companion key press does, such as when a camera goes on air.",
  ),
  feature(
    "module-resource-limits-v1",
    "2.0.15",
    "core",
    "matrix.md",
    "The resources service: bounded, leased claims so a module limits how many commands reach one device at once.",
  ),
  feature(
    "module-runtime-directory-v1",
    "2.0.15",
    "core",
    "contexts-and-local-state.md",
    "context.runtimeDirectory: a folder for local state that outlives module versions and is never exported.",
  ),
  feature(
    "module-disabled-state-v1",
    "2.0.15",
    "core",
    "contexts-and-local-state.md",
    "A module keeps running for local work, with no device traffic, while its connection is switched off.",
  ),
  feature(
    "module-contexts-v1",
    "2.0.15",
    "core",
    "contexts-and-local-state.md",
    "Logical contexts: one instance serves several named aliases, each with its own discovery, actions and feedback.",
  ),
  feature(
    "module-workspace-contexts-v1",
    "2.0.15",
    "core",
    "native-controls.md",
    "Contexts for a workspace module, which has no device connection of its own.",
  ),
  feature(
    "module-workspace-instances-v1",
    "2.0.15",
    "core",
    "workspace-instances.md",
    "instanceScope: 'workspace' runs one instance per workspace with no device connection.",
  ),
  feature(
    "module-workspace-actions-v1",
    "2.0.15",
    "core",
    "workspace-instances.md",
    "A workspace module's actions and feedback can be used on buttons.",
  ),
  feature(
    "module-saved-actions-v1",
    "2.0.15",
    "core",
    "contract.md",
    "migrateSavedActions upgrades operators' saved actions and feedback when a release changes their fields.",
  ),
  feature(
    "module-action-authoring-v1",
    "2.0.15",
    "core",
    "matrix.md",
    "actionUi: false keeps a module's actions out of the action lists while peers and saved buttons still run them.",
  ),
  feature(
    "module-presentation-v1",
    "2.0.2",
    "core",
    "contract.md",
    "Action lists show the module's own action labels and groups.",
  ),

  // Settings and fields
  feature(
    "module-settings-v1",
    "2.0.0",
    "settings",
    "contract.md",
    "Declared settings, shown and saved in Module Connections.",
  ),
  feature(
    "module-settings-choices-v1",
    "2.0.2",
    "settings",
    "contract.md",
    "A setting loads its choices from the module's choiceProvider.",
  ),
  feature(
    "module-settings-pages-v1",
    "2.1.0",
    "settings",
    "custom-pages.md",
    "placement: 'module-settings' shows a page's custom section with the connection's settings in Module Connections.",
  ),
  feature(
    "module-save-secret-v1",
    "2.5.0-beta.3",
    "settings",
    "contract.md",
    "Pair in Module Connections runs the backend pair hook and saves its result to one declared secret setting.",
  ),
  feature(
    "module-live-settings-v1",
    "2.0.15",
    "settings",
    "native-workbooks.md",
    "settingsUpdate: 'live' applies a saved setting through updateSettings without restarting the module.",
  ),
  feature(
    "module-fields-v2",
    "2.0.15",
    "settings",
    "contract.md",
    "Conditional fields, multi-choice, objects, arrays, whole-number limits and validation messages.",
  ),
  feature(
    "module-choices-v2",
    "2.0.15",
    "settings",
    "matrix.md",
    "Choice lists that search and page against the row being edited, through discoverChoices.",
  ),
  feature(
    "module-optional-numbers-v1",
    "2.0.15",
    "settings",
    "matrix.md",
    "An optional number may default to null and stay empty instead of becoming zero.",
  ),
  feature(
    "module-number-blank-v1",
    "2.4.0-beta.7",
    "settings",
    "controls.md",
    "A number box in a form may say what it reads when empty, such as Max, and takes any number typed.",
  ),

  // Button Matrix columns
  feature(
    "module-matrix-v1",
    "2.0.15",
    "matrix",
    "matrix.md",
    "The matrix descriptor: a module's own Button Matrix columns, fields, choices and controls.",
  ),
  feature(
    "module-matrix-context-v1",
    "2.0.15",
    "matrix",
    "matrix.md",
    "Takes over an older built-in adapter's columns, keeping operators' saved identities and layout.",
  ),
  feature(
    "module-matrix-row-fields-v1",
    "2.0.15",
    "matrix",
    "matrix.md",
    "Field rules change a cell's type, limits, choices and colour mode from other cells in its row.",
  ),
  feature(
    "module-matrix-migrations-v1",
    "2.0.15",
    "matrix",
    "matrix.md",
    "migrateSavedActions receives a row's saved Matrix sources, formulas included.",
  ),
  feature(
    "module-matrix-collections-v1",
    "2.0.15",
    "matrix",
    "matrix.md",
    "Ordered number lists and colour palettes in one cell, edited with Hubble's shared editors.",
  ),
  feature(
    "module-choice-bindings-v1",
    "2.0.15",
    "matrix",
    "matrix.md",
    "Picking one choice fills several fields of the row as a single edit.",
  ),
  feature(
    "module-matrix-input-source-v1",
    "2.0.15",
    "matrix",
    "matrix.md",
    "A cell keeps what the operator typed apart from the value it resolves to, so copy and fill use what they see.",
  ),
  feature(
    "module-matrix-cell-text-v1",
    "2.4.0-beta.11",
    "matrix",
    "matrix.md",
    "A cell says what a key should show for it now, such as a router's name, and a key whose text is = that cell follows it live.",
  ),
  feature(
    "module-matrix-summary-v1",
    "2.4.0-beta.14",
    "matrix",
    "matrix.md",
    "A module says what only it knows about its lane in the Button Matrix: a summary line, a warning, and why the lane needs a look.",
  ),
  feature(
    "module-matrix-cell-states-v1",
    "2.4.0-beta.14",
    "matrix",
    "matrix.md",
    "A module marks one of its own Matrix cells stale or not sent, with the reason, and Hubble draws the mark.",
  ),
  feature(
    "module-matrix-read-only-fields-v1",
    "2.4.0-beta.14",
    "matrix",
    "matrix.md",
    "A Matrix field says the module supplies its value, and Hubble draws it as a read-only cell.",
  ),
  feature(
    "module-matrix-fill-rules-v1",
    "2.0.15",
    "matrix",
    "matrix.md",
    "Each field says whether a fill drag copies it or continues a series.",
  ),
  feature(
    "module-matrix-choice-checklist-v1",
    "2.4.0-beta.14",
    "matrix",
    "matrix.md",
    "A choice's form can hold an ordered checklist: items the operator ticks and drags into order, drawn with Hubble's own checkboxes.",
  ),
  feature(
    "module-matrix-choice-presentation-v1",
    "2.0.15",
    "matrix",
    "matrix.md",
    "A choice can carry its own text colour.",
  ),
  feature(
    "module-matrix-field-presentation-v1",
    "2.0.15",
    "matrix",
    "matrix.md",
    "A field or its row rules set a text colour that shows without the device.",
  ),
  feature(
    "module-matrix-quiet-incomplete-v1",
    "2.0.15",
    "matrix",
    "matrix.md",
    "A blank required cell shows no editing hint. The row is still not published until it is complete.",
  ),
  feature(
    "module-matrix-hold-v1",
    "2.2.0",
    "matrix",
    "matrix.md",
    "A press row can also answer a hold of one, two or three seconds.",
  ),
  feature(
    "module-matrix-hold-color-v1",
    "2.2.0",
    "matrix",
    "matrix.md",
    "The module colours the disc that fills while a key is held.",
  ),
  feature(
    "module-matrix-collapsed-fields-v1",
    "2.4.0-beta.13",
    "matrix",
    "matrix.md",
    "A matrix names the fields its new columns keep on screen while collapsed, and in what order.",
  ),
  feature(
    "module-workspace-matrix-choices-v1",
    "2.0.15",
    "matrix",
    "native-controls.md",
    "A workspace module supplies Matrix choices through discoverChoices.",
  ),

  // Button Matrix feedback
  feature(
    "module-feedback-observers-v1",
    "2.0.15",
    "feedback",
    "matrix.md",
    "subscribeFeedback: live per-row feedback for the keys that use the module.",
  ),
  feature(
    "module-matrix-feedback-colors-v1",
    "2.2.0",
    "feedback",
    "matrix.md",
    "A matrix starts its columns with live cell colours switched off.",
  ),
  feature(
    "module-feedback-key-parts-v1",
    "2.2.0",
    "feedback",
    "matrix.md",
    "Feedback lights a key's outline or bar as well as its background.",
  ),
  feature(
    "module-feedback-key-effects-v1",
    "2.2.0",
    "feedback",
    "matrix.md",
    "A lit outline or bar can blink or fade.",
  ),
  feature(
    "module-feedback-triggers-v1",
    "2.2.0",
    "feedback",
    "matrix.md",
    "Named feedback states whose look the operator sets row by row, up to 16 of them.",
  ),
  feature(
    "module-feedback-trigger-conditions-v1",
    "2.2.0",
    "feedback",
    "matrix.md",
    "A row lists and lights only the triggers that apply to it.",
  ),
  feature(
    "module-feedback-trigger-groups-v1",
    "2.3.0",
    "feedback",
    "matrix.md",
    "Related triggers share one box, light together and are set as one.",
  ),
  feature(
    "module-feedback-triggers-64-v1",
    "2.3.0",
    "feedback",
    "matrix.md",
    "More than 16 feedback triggers, up to 64.",
  ),
  feature(
    "module-feedback-defaults-v1",
    "2.4.0-beta.2",
    "feedback",
    "custom-pages.md",
    "A page reads and changes the named feedback looks Hubble keeps for its keys.",
  ),
  feature(
    "module-feedback-legacy-rows-v1",
    "2.4.0-beta.9",
    "feedback",
    "matrix.md",
    "Rows of a Matrix kept on an older built-in column type (`legacy.adapter`, such as TSL Tally's) may carry `feedbackColor` and `feedbackTriggers`, so the key's Feedback column edits their triggers.",
  ),

  // Module pages
  feature(
    "module-pages-v1",
    "2.0.2",
    "pages",
    "declared-pages.md",
    "Sidebar pages made of declared settings, table, status and controls sections.",
  ),
  feature(
    "module-page-navigation-v1",
    "2.0.15",
    "pages",
    "native-workbooks.md",
    "A page replaces a built-in sidebar page or lists related setup pages under it.",
  ),
  feature(
    "module-page-controls-v1",
    "2.0.15",
    "pages",
    "declared-pages.md",
    "A controls section: fields that are not saved, with command, copy and download buttons.",
  ),
  feature(
    "module-custom-pages-v1",
    "2.0.15",
    "pages",
    "custom-pages.md",
    "A custom section: the module's own frontend in a page, talking to its backend through the page bridge.",
  ),
  feature(
    "module-custom-pages-full-page-v1",
    "2.0.18",
    "pages",
    "custom-pages.md",
    "layout: 'full-page' gives one custom section the whole app area.",
  ),
  feature(
    "module-frontend-settings-v1",
    "2.3.1-beta.1",
    "pages",
    "custom-pages.md",
    "A custom page shows and saves its module's own settings with saveSettings.",
  ),
  feature(
    "module-frontend-restart-v1",
    "2.3.1-beta.1",
    "pages",
    "custom-pages.md",
    "restart: 'keep-open' keeps a page open while its module restarts, with onRestart.",
  ),
  feature(
    "module-frontend-connection-settings-v1",
    "2.4.0-beta.14",
    "pages",
    "custom-pages.md",
    "A custom page reads the settings it saves with readSettings, keeps them in Module Connections too with settingsInConnections, and opens Module Connections with openConnections.",
  ),
  feature(
    "module-frontend-locked-v1",
    "2.4.0-beta.14",
    "pages",
    "custom-pages.md",
    "A page stays open while Hubble is not taking changes and hears of it with onLock.",
  ),
  feature(
    "module-page-windows-v1",
    "2.4.0-beta.1",
    "pages",
    "custom-pages.md",
    "windows: true says a page is built to be open in several windows, and lets it open named parts of itself.",
  ),
  feature(
    "module-page-icons-v1",
    "2.1.1",
    "pages",
    "declared-pages.md",
    "pages[].icon: the module's own icon for its sidebar tab.",
  ),
  feature(
    "module-page-wide-icons-v1",
    "2.2.3-beta.1",
    "pages",
    "declared-pages.md",
    "pages[].wideIcon: a wide logo beside the label in the expanded sidebar.",
  ),
  feature(
    "module-page-badges-v1",
    "2.3.1-beta.1",
    "pages",
    "declared-pages.md",
    "pages[].badge: a count on the sidebar tab, read from a published state value.",
  ),
  feature(
    "module-page-custom-badges-v1",
    "2.5.0-beta.7",
    "pages",
    "declared-pages.md",
    "pages[].badge's value may be the module's own marks: words and a colour, up to four at once.",
  ),
  feature(
    "module-theme-v1",
    "2.2.3-beta.9",
    "pages",
    "theme.md",
    "Hubble's stylesheet for a module page: its colours, sizes and dropdowns by name.",
  ),
  feature(
    "module-theme-design-v1",
    "2.4.0-beta.14",
    "pages",
    "theme.md",
    "More names in that stylesheet: pill buttons, lanes, state colours, cell states and spacing.",
  ),
  feature(
    "module-buttons-v1",
    "2.4.0-beta.14",
    "pages",
    "design.md",
    "That stylesheet draws a button by attribute: data-hubble-button is main, other, quiet or danger.",
  ),
  feature(
    "module-theme-motion-v1",
    "2.4.0-beta.14",
    "pages",
    "theme.md",
    "That stylesheet names how a control moves and Hubble's toast: --hubble-control-transition, --hubble-control-duration and the --hubble-toast-* names.",
  ),
  feature(
    "module-page-kit-v1",
    "2.4.0-beta.14",
    "pages",
    "page-kit.md",
    "The page kit: Hubble draws every general piece of a module page from marks and mounts, its look wins over the page's own CSS, and attachPage keeps focus through a redraw.",
  ),

  // Controls in a page
  feature(
    "module-sliders-v1",
    "2.1.0",
    "controls",
    "sliders.md",
    "Hubble's slider, as a field option or mounted with mountSlider.",
  ),
  feature(
    "module-controls-v1",
    "2.1.0",
    "controls",
    "controls.md",
    "Hubble's switch, segmented choice, stepper, timecode field, buttons, lamps, meters, XY pad, pickers, toast and confirm.",
  ),
  feature(
    "module-controls-inline-v1",
    "2.3.1-beta.1",
    "controls",
    "controls.md",
    "layout: 'inline' puts a switch or segmented choice on one line in a toolbar.",
  ),
  feature(
    "module-controls-disabled-reason-v1",
    "2.4.0-beta.14",
    "controls",
    "controls.md",
    "disabledReason says why a control or slider is disabled, as its tooltip and to a screen reader.",
  ),
  feature(
    "module-color-picker-v2",
    "2.2.0",
    "controls",
    "controls.md",
    "The colour picker takes allowNone, named colours and suggestions.",
  ),
  feature(
    "module-page-toast-undo-v1",
    "2.4.0-beta.2",
    "controls",
    "controls.md",
    "A toast offers Undo for five seconds and answers Command-Z while it shows.",
  ),
  feature(
    "module-choice-status-v1",
    "2.5.0-beta.2",
    "controls",
    "page-kit-overlays.md",
    "A choice of a cell's list and an item of a menu take `status`, drawn as Hubble's status dot.",
  ),

  // Spreadsheet controls in a page
  feature(
    "module-spreadsheet-controls-v1",
    "2.0.21",
    "spreadsheet",
    "spreadsheet-controls.md",
    "The Button Matrix's selection, cell editors, clipboard and fill on a grid the module draws.",
  ),
  feature(
    "module-spreadsheet-column-groups-v1",
    "2.0.21",
    "spreadsheet",
    "spreadsheet-controls.md",
    "Column groups that expand and collapse.",
  ),
  feature(
    "module-spreadsheet-layout-v1",
    "2.0.21",
    "spreadsheet",
    "spreadsheet-controls.md",
    "Resizing and drag-reordering of rows and columns.",
  ),
  feature(
    "module-spreadsheet-extended-editing-v1",
    "2.0.21",
    "spreadsheet",
    "spreadsheet-controls.md",
    "Context menus, checkboxes, batch clear and sparse clipboard selections.",
  ),
  feature(
    "module-spreadsheet-workbook-tools-v1",
    "2.0.21",
    "spreadsheet",
    "spreadsheet-controls.md",
    "Formula bar, undo and redo, Cut, freeze, zoom, dependent choices, row operations and worksheet tabs.",
  ),
  feature(
    "module-spreadsheet-toolbar-sections-v1",
    "2.0.21",
    "spreadsheet",
    "spreadsheet-controls.md",
    "Each part of the toolbar mounts on its own.",
  ),
  feature(
    "module-spreadsheet-column-editor-v1",
    "2.0.21",
    "spreadsheet",
    "spreadsheet-controls.md",
    "The Columns button, for showing, hiding and ordering columns.",
  ),
  feature(
    "module-spreadsheet-column-visibility-v1",
    "2.0.21",
    "spreadsheet",
    "spreadsheet-controls.md",
    "A collapsed group may show no fields, and a whole group can be hidden.",
  ),
  feature(
    "module-spreadsheet-column-paint-v1",
    "2.0.21",
    "spreadsheet",
    "spreadsheet-controls.md",
    "Dragging down the Columns checkboxes shows or hides many at once.",
  ),
  feature(
    "module-spreadsheet-column-sections-v1",
    "2.3.1-beta.3",
    "spreadsheet",
    "spreadsheet-controls.md",
    "The Columns editor gets the Button Matrix's sections: expand, collapse and what shows when collapsed.",
  ),
  feature(
    "module-spreadsheet-column-search-v1",
    "2.3.1-beta.3",
    "spreadsheet",
    "spreadsheet-controls.md",
    "The earlier search field, which searches column names only.",
  ),
  feature(
    "module-spreadsheet-column-clear-v1",
    "2.4.0-beta.2",
    "spreadsheet",
    "spreadsheet-controls.md",
    "Clear all in the Columns editor hides every column, with Undo.",
  ),
  feature(
    "module-spreadsheet-column-actions-v1",
    "2.4.0-beta.14",
    "spreadsheet",
    "spreadsheet-controls.md",
    "A page's own commands in the Columns editor's top row, such as one that makes every section match.",
  ),
  feature(
    "module-spreadsheet-choice-series-v1",
    "2.4.0-beta.8",
    "spreadsheet",
    "spreadsheet-controls.md",
    "In a series column, − and + count whole-number choice IDs such as router sources; other choices copy.",
  ),
  feature(
    "module-spreadsheet-text-size-v1",
    "2.0.21",
    "spreadsheet",
    "spreadsheet-controls.md",
    "The text-size control on its own.",
  ),
  feature(
    "module-spreadsheet-search-v1",
    "2.4.0-beta.1",
    "spreadsheet",
    "spreadsheet-controls.md",
    "The Button Matrix's search field: find cells, or keep only matching rows or columns.",
  ),
  feature(
    "module-spreadsheet-cell-states-v1",
    "2.4.0-beta.14",
    "spreadsheet",
    "spreadsheet-controls.md",
    "cellStates: true has Hubble draw each cell's state: read-only, not sent, stale, needs attention, not valid and a reported status.",
  ),
  feature(
    "module-spreadsheet-lanes-v1",
    "2.4.0-beta.14",
    "spreadsheet",
    "spreadsheet-controls.md",
    "A grid marked data-hubble-lanes is drawn as lanes: planes, gaps, a header with a status and a switch, a footer and row headings.",
  ),
  feature(
    "module-spreadsheet-empty-lanes-v1",
    "2.4.0-beta.14",
    "spreadsheet",
    "spreadsheet-controls.md",
    "A lane that shows no column is its header alone, with the switch under the name, and its controls say how wide that is.",
  ),
  feature(
    "module-spreadsheet-lane-switch-text-v1",
    "2.4.0-beta.14",
    "spreadsheet",
    "spreadsheet-controls.md",
    "A lane's switch takes `text`, a word drawn right before it, for a switch that is not the lane's own on/off.",
  ),
  feature(
    "module-spreadsheet-empty-lane-open-width-v1",
    "2.4.0-beta.14",
    "spreadsheet",
    "spreadsheet-controls.md",
    "`emptyWidth(openWidth)` keeps a lane that shows no column no wider than the lane open: its state words give way, then its name is cut short.",
  ),
  feature(
    "module-spreadsheet-history-v1",
    "2.4.0-beta.1",
    "spreadsheet",
    "spreadsheet-controls.md",
    "history: true has Hubble keep undo and redo for the grid.",
  ),

  // Tables Hubble draws
  feature(
    "module-table-workbook-v1",
    "2.0.15",
    "tables",
    "native-workbooks.md",
    "A table section drawn as a full workbook: formulas, fill, clipboard, sheets and saved layout.",
  ),
  feature(
    "module-table-spreadsheet-v1",
    "2.0.15",
    "tables",
    "native-workbooks.md",
    "Choices in a table cell that depend on other cells in its row.",
  ),
  feature(
    "module-table-selection-v1",
    "2.0.15",
    "tables",
    "native-workbooks.md",
    "selectionHighlight marks the selected cell or its whole row.",
  ),
  feature(
    "module-table-preview-v1",
    "2.0.15",
    "tables",
    "native-workbooks.md",
    "A computed table asks the module for a read-only preview of rows that are not saved yet.",
  ),
  feature(
    "module-table-presentation-v1",
    "2.0.15",
    "tables",
    "native-workbooks.md",
    "Computed columns name what they depend on, and rows can be highlighted.",
  ),
  feature(
    "module-table-live-v1",
    "2.0.15",
    "tables",
    "native-workbooks.md",
    "Live device values show in editable columns while saves are pending.",
  ),
  feature(
    "module-table-duplicate-policy-v1",
    "2.0.15",
    "tables",
    "native-workbooks.md",
    "duplicate: 'default' resets a column to its default when a row is duplicated.",
  ),
  feature(
    "module-workbook-field-rules-v1",
    "2.0.21",
    "tables",
    "native-workbooks.md",
    "fieldRules change a workbook cell's availability, default, choices and limits from other cells in its row.",
  ),
  feature(
    "module-workbook-formula-choice-labels-v1",
    "2.0.21",
    "tables",
    "native-workbooks.md",
    "A formula can use a choice's visible label.",
  ),

  // Documents, datasets and helpers
  feature(
    "module-documents-v1",
    "2.0.15",
    "data",
    "documents.md",
    "Portable documents: versioned saved data that travels with workspace export and import.",
  ),
  feature(
    "module-shared-documents-v1",
    "2.5.0-beta.10",
    "data",
    "documents.md",
    "Workspace modules can share one portable document by declaring the same participants.",
  ),
  feature(
    "module-document-preparation-v1",
    "2.0.15",
    "data",
    "documents.md",
    "The module validates and normalizes a document before it is saved.",
  ),
  feature(
    "module-document-migrations-v1",
    "2.0.15",
    "data",
    "documents.md",
    "Pure migrations upgrade a document when the selected version changes, or roll the selection back.",
  ),
  feature(
    "module-datasets-v1",
    "2.0.15",
    "data",
    "datasets.md",
    "Shared tables: discovery, reads, subscriptions and portable links to Hubble's and other modules' data.",
  ),
  feature(
    "module-helpers-v1",
    "2.0.15",
    "data",
    "helpers.md",
    "Declared Node or native helper processes that Hubble starts, limits and stops.",
  ),

  // Dialogs and alerts
  feature(
    "module-prompt-v1",
    "2.3.0",
    "operator",
    "prompts-and-alerts.md",
    "A dialog in HubDash asks the operator for numbers, then runs one of the module's actions with them.",
  ),
  feature(
    "module-prompt-update-v1",
    "2.3.0",
    "operator",
    "prompts-and-alerts.md",
    "An open dialog refreshes in place and keeps what the operator typed.",
  ),
  feature(
    "host-alert-choices-v1",
    "2.1.1",
    "operator",
    "prompts-and-alerts.md",
    "An alert says whether it shows a notification and whether it bounces the Dock icon.",
  ),

  // Keyboard and application menus
  feature(
    "module-native-controls-v1",
    "2.0.15",
    "native",
    "native-controls.md",
    "The keyboard service: shortcuts sent to an application the operator granted.",
  ),
  feature(
    "module-native-menus-v1",
    "2.0.15",
    "native",
    "native-controls.md",
    "native-menus@1: choose an application's exact menu item and watch which application has focus.",
  ),
  feature(
    "module-shortcut-editor-v1",
    "2.0.15",
    "native",
    "native-controls.md",
    "A field edits a keyboard shortcut with Hubble's shortcut editor.",
  ),

  // Working with other modules
  feature(
    "module-exchange-v1",
    "2.0.15",
    "peers",
    "peers.md",
    "Shared data, subscriptions and approved actions between modules, routed by Hubble.",
  ),
  feature(
    "module-exchange-peers-v1",
    "2.1.0",
    "peers",
    "peers.md",
    "Peers a module declares connect with no operator step.",
  ),
];

const byId = new Map(
  MODULE_HOST_FEATURE_CATALOG.map((item) => [item.id, item] as const),
);

/** What a feature name means, or undefined for a name this SDK does not know. */
export function moduleHostFeature(
  id: string,
): ModuleHostFeatureInfo | undefined {
  return byId.get(id);
}

/** The required features this SDK has never heard of, usually a misspelling. */
export function unknownModuleHostFeatures(
  requiredFeatures: readonly string[],
): string[] {
  return requiredFeatures.filter((id) => !byId.has(id));
}
