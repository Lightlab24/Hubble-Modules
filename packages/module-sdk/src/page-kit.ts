/**
 * The page kit (module-page-kit-v1): the general pieces of a module page, drawn by Hubble.
 *
 * A page marks its markup (`data-hubble-<piece>`) or calls a mount, and Hubble draws the look,
 * the states and the motion; the page decides placement and content. Hubble's look wins over
 * the page's own CSS unless one element carries `data-hubble-own="<reason>"`.
 *
 * A module that imports this entry requires the kit: add `module-page-kit-v1` to
 * `host.requiredFeatures`. There is no fallback for a Hubble without it.
 *
 * The functions come from the bundle Hubble serves to the page. `attachPage` loads it; call
 * `await attachPage({ root })` once when the page starts, before any mount. The mounts are
 * then plain calls that answer at once, as the skill writes them.
 */
import {
  loadControlsRuntime,
  loadedControlsRuntime,
} from "./controls-runtime.js";
import {
  MODULE_PAGE_KIT_FEATURE,
  type AttachPageOptions,
  type AttachedPage,
} from "./page-kit-contracts/k1-foundation.contract.js";
import type {
  ColumnsMenuOptions,
  DialogOptions,
  MenuOptions,
  MountedDialog,
  MountedMenu,
  MountedPopover,
  MountedSidePanel,
  PopoverOptions,
  PromptFormOptions,
  PromptFormResult,
  SidePanelOptions,
} from "./page-kit-contracts/k4-overlays.contract.js";

export * from "./page-kit-contracts/k1-foundation.contract.js";
export * from "./page-kit-contracts/k3-controls.contract.js";
export * from "./page-kit-contracts/k4-overlays.contract.js";
export * from "./page-kit-contracts/k5-sheet.contract.js";
export * from "./page-kit-contracts/k6-toast.contract.js";
export * from "./page-kit-marks.js";

/** `kind: "failure"` actions, `kind: "neutral"` and a confirmation's `details` are the kit's. */
export { confirm, showToast } from "./controls.js";

/** Hubble's stylesheet names how its pieces move: `--hubble-motion-*` and `--hubble-ease-*`. */
export const MODULE_THEME_MOTION_FEATURE = "module-theme-motion-v1";

/**
 * The exception to Hubble's look: on one element, with the reason as its value. The validator
 * lists each one, and fails one with no reason.
 */
export const PAGE_KIT_EXCEPTION_ATTRIBUTE = "data-hubble-own";

/** A stable identity on a focusable piece, so focus survives a redraw. */
export const PAGE_KIT_KEY_ATTRIBUTE = "data-hubble-key";

interface KitRuntime {
  readonly pageKitSupported?: boolean;
  attachPage(options: AttachPageOptions): AttachedPage;
  mountDialog(options: DialogOptions): MountedDialog;
  promptForm(options: PromptFormOptions): Promise<PromptFormResult>;
  mountSidePanel(options: SidePanelOptions): MountedSidePanel;
  mountPopover(options: PopoverOptions): MountedPopover;
  mountMenu(options: MenuOptions): MountedMenu;
  mountColumnsMenu(options: ColumnsMenuOptions): MountedMenu;
}

const MISSING = `Host does not supply ${MODULE_PAGE_KIT_FEATURE}`;

function kitOf(bundle: Record<string, unknown>): KitRuntime {
  if (bundle.pageKitSupported !== true || typeof bundle.attachPage !== "function")
    throw new Error(MISSING);
  return bundle as unknown as KitRuntime;
}

/**
 * Loads Hubble's bundle for this page. `attachPage` and `promptForm` do it themselves; call
 * this only to use a mount on a page that for some reason attaches later. Rejects outside a
 * Hubble custom page and on a Hubble without the kit.
 */
export async function loadPageKit(): Promise<void> {
  kitOf(await loadControlsRuntime(MODULE_PAGE_KIT_FEATURE));
}

/** Whether this Hubble has the page kit. A page that requires the kit never needs to ask. */
export async function pageKitSupported(): Promise<boolean> {
  try {
    await loadPageKit();
    return true;
  } catch {
    return false;
  }
}

/** The kit for a plain call. Throws until `attachPage` (or `loadPageKit`) has resolved. */
function kit(): KitRuntime {
  const bundle = loadedControlsRuntime();
  if (!bundle)
    throw new Error(
      "The page kit is not loaded yet: await attachPage({ root }) once when the page starts, before calling a mount",
    );
  return kitOf(bundle);
}

/**
 * Watches a module page: focus that survives a redraw (by `data-hubble-key`), one Tab stop
 * and arrow keys in tabs, toolbars and lists, a live region for statuses, tooltips from
 * `data-hubble-tip`, and the behaviour of fields, sort headings and busy buttons. Call it once,
 * with the element the page draws in; calling it twice on one element throws.
 */
export async function attachPage(
  options: AttachPageOptions,
): Promise<AttachedPage> {
  return kitOf(await loadControlsRuntime(MODULE_PAGE_KIT_FEATURE)).attachPage(
    options,
  );
}

/**
 * A dialog around the page's own element. Hubble draws the title, Cancel and the actions,
 * holds focus in it and gives it back. One dialog shows at a time; another waits its turn.
 */
export function mountDialog(options: DialogOptions): MountedDialog {
  return kit().mountDialog(options);
}

/** A few typed values, then one command. Resolves to the values, or null when cancelled. */
export async function promptForm(
  options: PromptFormOptions,
): Promise<PromptFormResult> {
  return kitOf(await loadControlsRuntime(MODULE_PAGE_KIT_FEATURE)).promptForm(
    options,
  );
}

/**
 * A panel at the right edge of a region, with the work still usable beside it. It lies over the
 * region, or with `dock: true` docks there and pushes the region's other children aside (it lies
 * over again at 760px wide and under).
 */
export function mountSidePanel(options: SidePanelOptions): MountedSidePanel {
  return kit().mountSidePanel(options);
}

/** A short note or a button or two that belongs to one control. */
export function mountPopover(options: PopoverOptions): MountedPopover {
  return kit().mountPopover(options);
}

/** A menu of commands and tick boxes on a button, or at a point for a row's own menu. */
export function mountMenu(options: MenuOptions): MountedMenu {
  return kit().mountMenu(options);
}

/**
 * A Columns menu on a toolbar button: which columns of a folded column group stay shown
 * ("Show when folded"). Ticks leave the menu open; each reports the whole kept list.
 */
export function mountColumnsMenu(options: ColumnsMenuOptions): MountedMenu {
  return kit().mountColumnsMenu(options);
}
