import { useEffect, useLayoutEffect, useRef } from "react";
import {
  mountSpreadsheetColumnGroup,
  type SpreadsheetCell,
  type SpreadsheetColumnGroup,
  type SpreadsheetColumnGroupControls,
} from "@hubble/module-sdk/spreadsheet-controls";
import {
  mountMenu,
  type MenuItem,
  type MountedMenu,
} from "@hubble/module-sdk/page-kit";
import {
  mountSegmented,
  type MountedControl,
} from "@hubble/module-sdk/controls";

/**
 * The router page's one adapter onto Hubble's page kit, for the pieces the redesign (December 12,
 * 2026) asks of the kit that are still being built by the kit's own session. Each is built here
 * on today's kit; when the kit's piece lands, only this file changes. What to switch:
 *
 * 1. SHEET_MARKS, on the grid: `data-hubble-sheet-rows="short"` for 30px rows and
 *    `data-hubble-sheet-not-sent="tint"` for Not sent as yellow words on a tint with no tag
 *    (router-kit-pieces, Hubble `claude/router-kit-pieces-ba551b` 414ed3a0). A Hubble without them
 *    ignores both marks: 38px rows and the Not sent tag, which widens its column to fit.
 * 2. stagedCell(): what a staged cell says; the look is the grid's mark above.
 * 3. failedCell(): a route that failed. Today's kit draws a refused value (`invalid`): the
 *    failure colour round the cell and the reason under the pointer.
 * 4. selectedSheetCells(): the cells selected in a sheet, so one pick stages every selected
 *    destination. The kit has no call for the selection yet; this reads the mark Hubble puts on a
 *    selected cell that is drawn. A selection that runs past the drawn rows is cut at them.
 * 5. TabsChoice: the page's Destinations | Matrix choice straight after the tabs, in the kit's
 *    tab row (`data-hubble-tabs-row`, `data-hubble-tabs-choice`, and `data-hubble-tab-fold` for
 *    the tab that moves into More at 480px; Hubble `claude/kit-pill-tabs` 903a9696). The SDK
 *    does not export these marks or TABS_FOLD_QUERY yet, so they are written here. ViewChoice
 *    (Hubble's segmented control) stays for a window with no tab row, such as Salvos opened from
 *    the sidebar.
 * 6. KitMenuButton: the Columns menu ("Show when folded") and More, on Hubble's menu. The kit's
 *    `mountColumnsMenu` (router-kit-pieces) is the Columns menu's own piece once the SDK has it.
 * 7. useColumnGroup(): a lane's header, and the folding group that keeps chosen columns, on
 *    `mountSpreadsheetColumnGroup` as it is today.
 */

/** Marks for the Destinations grid: 30px rows, and Not sent as a tint with no tag. */
export const SHEET_MARKS: Readonly<Record<string, string>> = Object.freeze({
  "data-hubble-sheet-rows": "short",
  "data-hubble-sheet-not-sent": "tint",
});

/** The kit's tab row: the tabs, then one choice about the whole page. */
export const TABS_ROW_MARKS = Object.freeze({
  row: "data-hubble-tabs-row",
  choice: "data-hubble-tabs-choice",
  /** On a tab that leaves the row in a narrow window, for the page's More menu to list. */
  fold: "data-hubble-tab-fold",
});
/** When the kit folds a marked tab out of the row (its TABS_FOLD_QUERY). */
export const TABS_FOLD_QUERY = "(max-width: 480px)";

/**
 * The choice after the tabs, as the kit's tab row draws it: a radio group, its arrows and its Tab
 * stop Hubble's. Dimmed, with why, where it doesn't apply.
 */
export function TabsChoice<T extends string>({
  label,
  onChange,
  options,
  value,
  disabledReason,
}: {
  readonly label: string;
  readonly onChange: (value: T) => void;
  readonly options: readonly { readonly id: T; readonly label: string }[];
  readonly value: T;
  readonly disabledReason?: string | undefined;
}): React.JSX.Element {
  const disabled = disabledReason !== undefined;
  return (
    <div
      {...{ [TABS_ROW_MARKS.choice]: "" }}
      role="radiogroup"
      aria-label={label}
      data-hubble-tip={disabledReason}
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={option.id === value}
          tabIndex={option.id === value ? undefined : -1}
          data-hubble-key={`show-as-${option.id}`}
          disabled={disabled}
          onClick={() => {
            if (option.id !== value) onChange(option.id);
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** A route held for Take, in the cell. */
export function stagedCell(): Pick<SpreadsheetCell, "notSent"> {
  return { notSent: true };
}

/** A route that failed, in the cell, with why. */
export function failedCell(reason: string): Pick<SpreadsheetCell, "invalid"> {
  return { invalid: reason };
}

/** The cells Hubble shows selected in a sheet, among the rows the page has drawn. */
export function selectedSheetCells(
  root: HTMLElement | null,
): readonly { readonly rowId: string; readonly columnId: string }[] {
  if (root === null) return [];
  return [
    ...root.querySelectorAll<HTMLElement>(
      "[data-hubble-row][data-hubble-column][data-hubble-spreadsheet-selected]",
    ),
  ].flatMap((cell) => {
    const rowId = cell.getAttribute("data-hubble-row");
    const columnId = cell.getAttribute("data-hubble-column");
    return rowId === null || columnId === null ? [] : [{ rowId, columnId }];
  });
}

/** Destinations | Matrix, after the tabs. Dimmed (and still in place) where it doesn't apply. */
export function ViewChoice<T extends string>({
  label,
  onChange,
  options,
  value,
  disabledReason,
}: {
  readonly label: string;
  readonly onChange: (value: T) => void;
  readonly options: readonly { readonly id: T; readonly label: string }[];
  readonly value: T;
  /** Set where the choice doesn't apply, such as on Names or Settings. */
  readonly disabledReason?: string | undefined;
}): React.JSX.Element {
  const root = useRef<HTMLSpanElement | null>(null);
  const control = useRef<MountedControl | null>(null);
  const latest = useRef({ onChange, options, value, disabledReason });
  useLayoutEffect(() => {
    latest.current = { onChange, options, value, disabledReason };
    control.current?.refresh();
  });
  useEffect(() => {
    const element = root.current;
    if (element === null) return;
    let cancelled = false;
    void mountSegmented({
      root: element,
      label,
      layout: "inline",
      getState: () => ({
        value: latest.current.value,
        options: latest.current.options.map((option) => ({
          value: option.id,
          label: option.label,
        })),
        ...(latest.current.disabledReason === undefined
          ? {}
          : { disabled: true, disabledReason: latest.current.disabledReason }),
      }),
      onValueChange: (next) => {
        if (next === latest.current.value) return;
        latest.current = { ...latest.current, value: next as T };
        latest.current.onChange(next as T);
      },
    }).then(
      (mounted) => {
        if (cancelled) mounted.dispose();
        else control.current = mounted;
      },
      (error: unknown) => {
        console.error(`${label} choice unavailable`, error);
      },
    );
    return () => {
      cancelled = true;
      control.current?.dispose();
      control.current = null;
    };
  }, [label]);
  return <span ref={root} className="router-view-choice" />;
}

/**
 * A button with Hubble's menu. `items` is read each time the menu opens and after a tick box
 * changes; `groupLabels` heads a group of items, such as "Show when folded".
 */
export function KitMenuButton({
  label,
  items,
  groupLabels,
  align = "start",
  children,
  keyName,
  iconOnly = false,
  disabled = false,
}: {
  readonly label: string;
  readonly items: () => readonly MenuItem[];
  readonly groupLabels?: Readonly<Record<string, string>>;
  readonly align?: "start" | "end";
  readonly children: React.ReactNode;
  readonly keyName: string;
  readonly iconOnly?: boolean;
  readonly disabled?: boolean;
}): React.JSX.Element {
  const anchor = useRef<HTMLButtonElement | null>(null);
  const latest = useRef(items);
  const menu = useRef<MountedMenu | null>(null);
  useLayoutEffect(() => {
    latest.current = items;
    if (menu.current?.isOpen() === true) menu.current.update();
  });
  const groups = JSON.stringify(groupLabels ?? {});
  useEffect(() => {
    const element = anchor.current;
    if (element === null) return;
    const mounted = mountMenu({
      anchor: element,
      label,
      align,
      items: () => latest.current(),
      groupLabels: JSON.parse(groups) as Record<string, string>,
    });
    menu.current = mounted;
    return () => {
      menu.current = null;
      mounted.dispose();
    };
  }, [align, groups, label]);
  return (
    <button
      ref={anchor}
      type="button"
      data-hubble-button="quiet"
      data-hubble-key={keyName}
      aria-haspopup="menu"
      aria-label={iconOnly ? label : undefined}
      data-hubble-tip={iconOnly ? label : undefined}
      data-icon-only={iconOnly ? "true" : undefined}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

/**
 * Hubble's lane header in an empty slot of the page's header cell: the name, a quiet line, the
 * collapse box and the "+N columns" chip of a folding group, and the kit's own "Shown when
 * collapsed" choice on it. `group` is read at every refresh.
 */
export function useColumnGroup(
  slot: React.RefObject<HTMLElement | null>,
  group: SpreadsheetColumnGroup,
  onChange: (next: SpreadsheetColumnGroup) => void,
  onError: (message: string) => void,
): void {
  const latest = useRef({ group, onChange, onError });
  const controls = useRef<SpreadsheetColumnGroupControls | null>(null);
  useLayoutEffect(() => {
    latest.current = { group, onChange, onError };
    controls.current?.refresh();
  });
  useEffect(() => {
    const root = slot.current;
    if (root === null) return;
    let cancelled = false;
    void mountSpreadsheetColumnGroup({
      root,
      getGroup: () => latest.current.group,
      onChange: (next) => {
        latest.current.onChange(next);
      },
      onError: (error) => {
        latest.current.onError(error.message);
      },
    }).then(
      (mounted) => {
        if (cancelled) mounted.dispose();
        else controls.current = mounted;
      },
      (error: unknown) => {
        if (!cancelled)
          latest.current.onError(
            `${latest.current.group.label} heading unavailable: ${error instanceof Error ? error.message : String(error)}`,
          );
      },
    );
    return () => {
      cancelled = true;
      controls.current?.dispose();
      controls.current = null;
    };
  }, [slot]);
}
