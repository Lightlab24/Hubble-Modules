import {
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import {
  mountSpreadsheetColumnGroup,
  type SpreadsheetCell,
  type SpreadsheetColumnGroup,
  type SpreadsheetColumnGroupControls,
  type SpreadsheetControls,
} from "@hubble/module-sdk/spreadsheet-controls";
import {
  mountColumnsMenu,
  type PageKitMark,
  mountMenu,
  type ColumnsMenuColumn,
  type MenuItem,
  type MenuSearch,
  type MountedMenu,
} from "@hubble/module-sdk/page-kit";
import {
  mountSegmented,
  type MountedControl,
} from "@hubble/module-sdk/controls";

/**
 * The router page's pieces of Hubble's page kit that the redesign (December 12, 2026) asked the
 * kit for, in one place. Each is the kit's own piece now (module-page-kit-v1):
 *
 * 1. SHEET_MARKS, on the grid: `data-hubble-sheet-rows="short"` for 30px rows and
 *    `data-hubble-sheet-not-sent="tint"` for Not sent as yellow words on a tint with no tag.
 * 2. stagedCell(): what a staged cell says; the look is the grid's mark above.
 * 3. failedCell(): a route that failed: the kit's refused value (`invalid`), the failure colour
 *    round the cell and the reason under the pointer.
 * 4. selectedSheetCells(): every selected cell, from the sheet's own selection
 *    (`controls.selection()`), so one pick stages every selected destination.
 * 5. TabsChoice: Destinations | Matrix straight after the tabs, in the kit's tab row
 *    (`data-hubble-tabs-row`, `data-hubble-tabs-choice`, `data-hubble-tab-fold` for the tab that
 *    moves into More while Hubble marks the row folded, useTabsFolded). ViewChoice (Hubble's segmented control) is
 *    for a window with no tab row, such as Salvos opened from the sidebar.
 * 6. ColumnsMenuButton: the Columns menu ("Show when folded"), the kit's `mountColumnsMenu`.
 *    KitMenuButton: More, on Hubble's menu.
 * 7. useColumnGroup(): a lane's header and the folding group that keeps chosen columns,
 *    `mountSpreadsheetColumnGroup`.
 */

/** Marks for the Destinations grid: 30px rows, and Not sent as a tint with no tag. */
export const SHEET_MARKS: Readonly<Record<string, string>> = Object.freeze({
  "data-hubble-sheet-rows": "short",
  "data-hubble-sheet-not-sent": "tint",
});

/** The kit's tab row: the tabs, then one choice about the whole page (module-page-kit-v1). */
export const TABS_ROW_MARKS = Object.freeze({
  row: "data-hubble-tabs-row",
  choice: "data-hubble-tabs-choice",
  /** On a tab that leaves the row when the row has no room, for the page's More menu to list. */
  fold: "data-hubble-tab-fold",
} satisfies Record<string, PageKitMark>);
/**
 * Hubble writes this on the element the page attached while marked tabs are folded out of the
 * row: at 480px or less, and wherever else the row runs out of room. More lists them then. The
 * page only reads it.
 */
const TABS_FOLDED_MARK = "data-hubble-tabs-folded";

/**
 * Whether Hubble has folded the marked tabs out of the row, read from its mark on the attached
 * root (the page attaches document.body), and followed as it changes. Hubble decides by the row's
 * room, not by a width, so the page does not read TABS_FOLD_QUERY for this.
 */
export function useTabsFolded(root: HTMLElement = document.body): boolean {
  return useSyncExternalStore(
    (changed) => {
      const observer = new MutationObserver(changed);
      observer.observe(root, {
        attributes: true,
        attributeFilter: [TABS_FOLDED_MARK],
      });
      return () => {
        observer.disconnect();
      };
    },
    () => root.hasAttribute(TABS_FOLDED_MARK),
    () => false,
  );
}

/**
 * The choice after the tabs, as the kit's tab row draws it: a radio group, its arrows and its Tab
 * stop Hubble's. Dimmed, with why, where it doesn't apply: its radios are aria-disabled, not
 * disabled, so the group keeps its Tab stop, and Hubble gives each dimmed radio the group's tip as
 * its description and shows the tip on keyboard focus. A press on a dimmed radio does nothing.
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
          aria-disabled={disabled ? "true" : undefined}
          onClick={() => {
            if (disabled) return;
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

/**
 * Every cell selected in a sheet, drawn or not, from Hubble's own selection
 * (`controls.selection()`, the page kit's). Before the sheet's controls are mounted, and on a
 * Hubble whose controls have no `selection`, it reads the mark Hubble puts on a selected cell that
 * is drawn.
 */
export function selectedSheetCells(
  controls: Pick<SpreadsheetControls, "selection"> | null,
  root: HTMLElement | null,
): readonly { readonly rowId: string; readonly columnId: string }[] {
  if (controls !== null && typeof controls.selection === "function")
    return controls.selection().cells.map(({ rowId, columnId }) => ({
      rowId,
      columnId,
    }));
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
  search,
}: {
  readonly label: string;
  readonly items: () => readonly MenuItem[];
  readonly groupLabels?: Readonly<Record<string, string>>;
  readonly align?: "start" | "end";
  readonly children: React.ReactNode;
  readonly keyName: string;
  readonly iconOnly?: boolean;
  readonly disabled?: boolean;
  /** Hubble's search field as the menu's first row, for a menu of many items. */
  readonly search?: MenuSearch;
}): React.JSX.Element {
  const anchor = useRef<HTMLButtonElement | null>(null);
  const latest = useRef(items);
  const menu = useRef<MountedMenu | null>(null);
  useLayoutEffect(() => {
    latest.current = items;
    if (menu.current?.isOpen() === true) menu.current.update();
  });
  const groups = JSON.stringify(groupLabels ?? {});
  const searchLabel = search?.label;
  const searchPlaceholder = search?.placeholder;
  useEffect(() => {
    const element = anchor.current;
    if (element === null) return;
    const mounted = mountMenu({
      anchor: element,
      label,
      align,
      items: () => latest.current(),
      groupLabels: JSON.parse(groups) as Record<string, string>,
      ...(searchLabel === undefined
        ? {}
        : {
            search: {
              label: searchLabel,
              ...(searchPlaceholder === undefined
                ? {}
                : { placeholder: searchPlaceholder }),
            },
          }),
    });
    menu.current = mounted;
    return () => {
      menu.current = null;
      mounted.dispose();
    };
  }, [align, groups, label, searchLabel, searchPlaceholder]);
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
 * The toolbar's Columns button and Hubble's Columns menu on it ("Show when folded"): which
 * columns a folded column group keeps. `columns` and `kept` are read each time the menu opens
 * and after each tick; `onChange` gets the whole kept list.
 */
export function ColumnsMenuButton({
  keyName,
  columns,
  kept,
  onChange,
  onError,
}: {
  readonly keyName: string;
  readonly columns: () => readonly ColumnsMenuColumn[];
  readonly kept: () => readonly string[];
  readonly onChange: (kept: readonly string[]) => void;
  readonly onError: (message: string) => void;
}): React.JSX.Element {
  const anchor = useRef<HTMLButtonElement | null>(null);
  const latest = useRef({ columns, kept, onChange, onError });
  const menu = useRef<MountedMenu | null>(null);
  useLayoutEffect(() => {
    latest.current = { columns, kept, onChange, onError };
    if (menu.current?.isOpen() === true) menu.current.update();
  });
  useEffect(() => {
    const element = anchor.current;
    if (element === null) return;
    const mounted = mountColumnsMenu({
      anchor: element,
      align: "end",
      columns: () => latest.current.columns(),
      kept: () => latest.current.kept(),
      onChange: (next) => {
        latest.current.onChange(next);
      },
      onError: (error) => {
        latest.current.onError(error.message);
      },
    });
    menu.current = mounted;
    return () => {
      menu.current = null;
      mounted.dispose();
    };
  }, []);
  return (
    <button
      ref={anchor}
      type="button"
      data-hubble-button="quiet"
      data-hubble-key={keyName}
      aria-haspopup="menu"
    >
      Columns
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
