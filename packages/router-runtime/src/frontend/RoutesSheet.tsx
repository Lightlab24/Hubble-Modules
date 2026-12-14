import {
  mountSpreadsheetControls,
  spreadsheetLaneCell,
  SPREADSHEET_LANE_ATTRIBUTES,
  type SpreadsheetCell,
  type SpreadsheetColumn,
  type SpreadsheetColumnGroup,
  type SpreadsheetControls,
} from "@hubble/module-sdk/spreadsheet-controls";
import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { useSheetRowHeight } from "./drawn-row-height.js";
import { useSheetRowFollow } from "./sheet-row-follow.js";
import { useSheetViewport } from "./sheet-viewport.js";
import { refusedCell, type SheetRefusal } from "./sheet-refusal.js";

import type { RouterDestinationRow, RouterState } from "./router-state.js";
import {
  ALL_LEVELS_COLUMN_ID,
  failedCellReason,
  keptColumnIds,
  keptLevelsFromColumnIds,
  pickForSelection,
  routesSheetCell,
  sourcesFold,
  stagedCellReplaces,
  visibleSourceColumns,
  type RouteCellOverlay,
  type RouteEditBatch,
  type RoutesSheetColumn,
} from "./routes-sheet-model.js";
import {
  destinationsLayoutsEqual,
  type DestinationsLayout,
} from "../destinations-layout.js";
import {
  failedCell,
  selectedSheetCells,
  SHEET_MARKS,
  stagedCell,
  useColumnGroup,
} from "./router-kit-adapter.js";

const OVERSCAN_ROWS = 8;

type Overlay = (
  destination: number,
  level: number,
) => RouteCellOverlay | undefined;

export interface RoutesSheetRowEntry {
  readonly address: number;
  readonly label: string | null;
}

export interface RoutesSheetProps {
  readonly state: RouterState;
  /** Every column of the Sources lane: All and each level, or a one-level router's Source. */
  readonly columns: readonly RoutesSheetColumn[];
  /** The Sources lane folded, and the levels it keeps when folded. */
  readonly layout: DestinationsLayout;
  /** The collapse box or the kit's own "Shown when collapsed" changed the layout. */
  readonly onLayoutChange: (layout: DestinationsLayout) => void;
  /** How many destinations the router has, beside the Destinations lane's name. */
  readonly destinationCount: number;
  /** Automatic Take is on: a pick routes at once, and the Sources lane says so. */
  readonly automaticTake: boolean;
  readonly rows: readonly RoutesSheetRowEntry[];
  /** The destination search narrowing `rows`. */
  readonly search: string | null;
  /** Source names by address. */
  readonly labels: ReadonlyMap<number, string | null>;
  readonly choices: readonly {
    readonly value: string;
    readonly label: string;
  }[];
  readonly editable: boolean;
  /** An empty cell still offers its source list on a router that reports them. */
  readonly unassignedRoutable: boolean;
  readonly overlay: Overlay;
  /** Changes whenever `overlay` would return something new. */
  readonly overlayRevision: string;
  /** One pick, paste, fill or Delete. The page decides what it does to routes. */
  readonly onEdit: (batch: RouteEditBatch) => void;
  /** A piece of Hubble's kit could not start: a failure. */
  readonly onError: (message: string) => void;
  /** Hubble's sheet did not take a gesture: for the last line, never a toast. */
  readonly onRefusal: (reason: string) => void;
  /** The last gesture, if the page did not take it: its cells keep what was typed, with why. */
  readonly refused: SheetRefusal | null;
  /** The empty element in the sheet's toolbar where Hubble draws its zoom control. */
  readonly zoomSlot: RefObject<HTMLElement | null>;
}

/** The Destinations lane's one column, as the kit's lane header names it. */
const NAME_COLUMN: SpreadsheetColumn = { id: "name", label: "Name" };

/**
 * Hubble supplies selection, keyboard handling and the type-to-search source
 * list; this package owns the cells, their data and what a pick does.
 */
export function RoutesSheet({
  state,
  columns: allColumns,
  layout,
  onLayoutChange,
  destinationCount,
  automaticTake,
  rows,
  search,
  labels,
  choices,
  editable,
  unassignedRoutable,
  overlay,
  overlayRevision,
  onEdit,
  onError,
  onRefusal,
  refused,
  zoomSlot,
}: RoutesSheetProps): React.JSX.Element {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLTableElement | null>(null);
  const destinationsSlot = useRef<HTMLSpanElement | null>(null);
  const sourcesSlot = useRef<HTMLSpanElement | null>(null);
  // Folded, the Sources lane shows All and the kept levels; its other cells are not drawn.
  const columns = useMemo(
    () => visibleSourceColumns(allColumns, layout),
    [allColumns, layout],
  );
  const folds = sourcesFold(allColumns);
  const levelCount = allColumns.filter(
    ({ id }) => id !== ALL_LEVELS_COLUMN_ID,
  ).length;
  // Hubble draws a sheet row; the spacers and the window of drawn rows follow its height.
  const rowHeight = useSheetRowHeight(gridRef, 'tbody > tr[role="row"]');
  const controlsRef = useRef<SpreadsheetControls | null>(null);
  const [firstVisible, setFirstVisible] = useState(0);
  const [viewportRows, setViewportRows] = useState(40);
  // Hubble's pan and zoom: the rows in view are worked out at the zoom the grid is laid out at.
  const laid = useSheetViewport({
    root: gridRef,
    viewport: viewportRef,
    slot: zoomSlot,
    name: "routes",
    onZoom: (next) => {
      const viewport = viewportRef.current;
      if (viewport !== null)
        setFirstVisible(Math.floor(viewport.scrollTop / (rowHeight * next)));
      controlsRef.current?.refresh();
    },
    onError: (message) => {
      latest.current.onError(message);
    },
  });

  useColumnGroup(
    destinationsSlot,
    {
      id: "destinations",
      label: "Destinations",
      subLabel: String(destinationCount),
      columns: [NAME_COLUMN],
      expanded: true,
      // Its one column is always shown, so it has no collapse box.
      collapsedColumnIds: [NAME_COLUMN.id],
    },
    () => undefined,
    onError,
  );
  const sourcesGroup: SpreadsheetColumnGroup = {
    id: "sources",
    label: "Sources",
    ...(folds && !layout.sourcesFolded
      ? { subLabel: `${String(levelCount)} levels` }
      : {}),
    columns: allColumns.map(({ id, label }) => ({ id, label })),
    expanded: !layout.sourcesFolded || !folds,
    // A one-level router's lane keeps its one column, so it has nothing to fold.
    collapsedColumnIds: folds
      ? keptColumnIds(allColumns, layout)
      : allColumns.map(({ id }) => id),
    separate: true,
    ...(automaticTake
      ? { status: { tone: "attention", text: "routes at once" } as const }
      : {}),
  };
  useColumnGroup(
    sourcesSlot,
    sourcesGroup,
    (next) => {
      if (!folds) return;
      // All stays whatever the kit's own choice says: it is the lane's first column.
      const changed: DestinationsLayout = {
        sourcesFolded: !next.expanded,
        keptLevels: keptLevelsFromColumnIds(
          allColumns,
          next.collapsedColumnIds,
        ),
      };
      if (!destinationsLayoutsEqual(changed, layout)) onLayoutChange(changed);
    },
    onError,
  );

  const rowIds = useMemo(
    () => rows.map(({ address }) => String(address)),
    [rows],
  );
  // A key on a row scrolled out of the drawn rows: scroll so it is drawn (revealCell), and follow
  // the cell an arrow key moves to (onSelection).
  const follow = useSheetRowFollow({
    viewport: viewportRef,
    grid: gridRef,
    rowIds,
    rowSize: rowHeight * laid,
  });
  // Source numbers count: + steps to the next source and − to the one before, C copies.
  // A Hubble without module-spreadsheet-choice-series-v1 copies under every handle.
  const hostColumns = useMemo<readonly SpreadsheetColumn[]>(
    () => columns.map(({ id, label }) => ({ id, label, fill: "series" })),
    [columns],
  );

  const latest = useRef({
    state,
    columns,
    rowIds,
    hostColumns,
    choices,
    editable,
    unassignedRoutable,
    overlay,
    onEdit,
    onError,
    onRefusal,
    refused,
  });
  useLayoutEffect(() => {
    latest.current = {
      state,
      columns,
      rowIds,
      hostColumns,
      choices,
      editable,
      unassignedRoutable,
      overlay,
      onEdit,
      onError,
      onRefusal,
      refused,
    };
  });

  useEffect(() => {
    const root = gridRef.current;
    const viewport = viewportRef.current;
    if (root === null || viewport === null) return;
    let cancelled = false;
    let mounted: SpreadsheetControls | null = null;
    void mountSpreadsheetControls({
      root,
      viewport,
      extendedEditing: true,
      // Hubble draws a route that has not reached the router, in words and not colour alone.
      cellStates: true,
      getRows: () => latest.current.rowIds,
      revealCell: follow.revealCell,
      onSelection: follow.onSelection,
      getColumns: () => latest.current.hostColumns,
      getCell: ({ rowId, columnId }): SpreadsheetCell | null => {
        const current = latest.current;
        const column = current.columns.find(({ id }) => id === columnId);
        const destination = Number(rowId);
        if (column === undefined || !Number.isInteger(destination)) return null;
        const row = current.state.destinations.get(destination);
        const cell = routesSheetCell(
          column,
          (level) => row?.routes.get(level),
          (level) => current.overlay(destination, level),
          current.unassignedRoutable,
        );
        const failed = cell.phase === "failed";
        // A value the page did not take: what was typed stays, red, with why.
        const refusedHere = refusedCell(current.refused, rowId, columnId);
        if (refusedHere !== null)
          return {
            value: cell.kind === "source" ? String(cell.source) : "",
            readOnly:
              !current.editable ||
              (cell.kind === "unknown" && !current.unassignedRoutable),
            choices: current.choices,
            ...(cell.kind === "mixed" && refusedHere.value === undefined ? { mixed: true } : {}),
            ...refusedHere,
          };
        return {
          value: cell.kind === "source" ? String(cell.source) : "",
          readOnly:
            !current.editable ||
            (cell.kind === "unknown" && !current.unassignedRoutable),
          choices: current.choices,
          // Levels that hold different sources: Hubble writes "Mixed".
          ...(cell.kind === "mixed" ? { mixed: true } : {}),
          // Typed here and held for Take is Not sent; on its way to the router is sending; a
          // Take that didn't happen is failed, with why.
          ...(cell.phase === "staged"
            ? stagedCell()
            : failed
              ? failedCell(
                  failedCellReason(column, (level) =>
                    current.overlay(destination, level),
                  ),
                )
              : cell.phase !== null && cell.phase !== undefined
                ? { sending: true }
                : {}),
        };
      },
      onEdit: (batch) => {
        // One pick while several cells are selected stages it on every selected destination.
        latest.current.onEdit(
          pickForSelection(
            batch,
            selectedSheetCells(controlsRef.current, gridRef.current),
          ),
        );
      },
      // Hubble's sheet did not take a paste, a fill or a selection. It is said on the last line,
      // with the sheet named, and is no failure of a route.
      onError: (error) => {
        latest.current.onRefusal(`Routes sheet: ${error.message}`);
      },
    }).then(
      (controls) => {
        if (cancelled) {
          controls.dispose();
          return;
        }
        mounted = controls;
        controlsRef.current = controls;
      },
      (error: unknown) => {
        if (!cancelled)
          latest.current.onError(
            `Routes sheet unavailable: ${error instanceof Error ? error.message : String(error)}`,
          );
      },
    );
    return () => {
      cancelled = true;
      mounted?.dispose();
      controlsRef.current = null;
    };
  }, [follow]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (viewport === null) return;
    const measure = (): void => {
      setViewportRows(Math.ceil(viewport.clientHeight / (rowHeight * laid)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => {
      observer.disconnect();
    };
  }, [rowHeight, laid]);

  // A new search starts at its first match.
  useLayoutEffect(() => {
    if (viewportRef.current !== null) viewportRef.current.scrollTop = 0;
    setFirstVisible(0);
  }, [search]);

  const start = Math.max(0, firstVisible - OVERSCAN_ROWS);
  const end = Math.min(
    rows.length,
    firstVisible + viewportRows + OVERSCAN_ROWS,
  );

  // Rows that scroll into view need the selection painted onto their new cells.
  useLayoutEffect(() => {
    controlsRef.current?.refresh();
  }, [start, end, rowIds, columns, editable, overlayRevision, refused]);

  const visibleRows = useMemo(() => rows.slice(start, end), [end, rows, start]);

  const lane = SPREADSHEET_LANE_ATTRIBUTES.cell;
  const gap = { [SPREADSHEET_LANE_ATTRIBUTES.gap]: "" };
  const lastRow = rows.length > 0 && end === rows.length ? rows.length - 1 : -1;
  return (
    <div
      ref={viewportRef}
      className="router-sheet-viewport"
      data-hubble-sheet-scroll
      data-hubble-region-content
      onScroll={(event) => {
        setFirstVisible(
          Math.floor(event.currentTarget.scrollTop / (rowHeight * laid)),
        );
      }}
    >
      {/* Two lanes, as the Button Matrix draws them: Destinations, which stays put on a
          sideways pan, and Sources (All, then a column for each level), which folds. */}
      <table
        ref={gridRef}
        className="router-sheet router-lanes-sheet"
        data-hubble-sheet
        {...{ [SPREADSHEET_LANE_ATTRIBUTES.grid]: "" }}
        {...SHEET_MARKS}
        role="grid"
        aria-label="Routes"
        aria-rowcount={rows.length + 2}
        aria-colcount={columns.length + 2}
        data-editable={editable}
      >
        <colgroup>
          <col className="router-sheet-gutter-column" />
          <col className="router-sheet-name-column" />
          <col className="router-sheet-gap-column" />
          {columns.map(({ id }) => (
            <col key={id} className="router-sheet-route-column" />
          ))}
        </colgroup>
        <thead>
          <tr role="row" aria-rowindex={1} className="router-sheet-lane-headers">
            <th
              role="columnheader"
              className="router-sheet-gutter"
              data-hubble-corner
              data-hubble-pinned
              data-hubble-frozen
              rowSpan={2}
              aria-label="Number"
            />
            <th
              role="columnheader"
              className="router-sheet-name"
              data-hubble-lane-header
              {...{ [lane]: "start end top" }}
              data-hubble-pinned
              data-hubble-frozen="edge"
            >
              <span ref={destinationsSlot} />
            </th>
            <th aria-hidden="true" {...gap} data-hubble-pinned />
            <th
              role="columnheader"
              data-hubble-lane-header
              {...{ [lane]: "start end top" }}
              data-hubble-pinned
              colSpan={Math.max(1, columns.length)}
            >
              <span ref={sourcesSlot} />
            </th>
          </tr>
          <tr role="row" aria-rowindex={2} className="router-sheet-column-names">
            <th
              role="columnheader"
              className="router-sheet-name"
              data-hubble-column-heading
              {...{ [lane]: "start end" }}
              data-hubble-pinned
              data-hubble-frozen="edge"
            >
              Name
            </th>
            <th aria-hidden="true" {...gap} data-hubble-pinned />
            {columns.map(({ id, label }, index) => (
              <th
                key={id}
                role="columnheader"
                data-hubble-column-heading
                data-hubble-column={id}
                {...{ [lane]: sourceLaneWords(columns, index, false) }}
                data-hubble-pinned
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {start > 0 ? <SpacerRow height={start * rowHeight} /> : null}
          {visibleRows.map(({ address, label }, offset) => (
            <RoutesSheetRow
              key={address}
              address={address}
              rowIndex={start + offset + 3}
              last={start + offset === lastRow}
              name={state.destinations.get(address)?.label ?? label}
              row={state.destinations.get(address)}
              columns={columns}
              labels={labels}
              editable={editable}
              unassignedRoutable={unassignedRoutable}
              overlay={overlay}
              overlayRevision={overlayRevision}
              refused={refused}
            />
          ))}
          {end < rows.length ? (
            <SpacerRow height={(rows.length - end) * rowHeight} />
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Where a Sources lane cell sits, for `data-hubble-lane`: the lane's ends, and the faint divider
 * between All and the first level.
 */
function sourceLaneWords(
  columns: readonly RoutesSheetColumn[],
  index: number,
  bottom: boolean,
): string {
  const words = spreadsheetLaneCell({
    column: index,
    columns: columns.length,
    bottom,
  });
  return index === 1 && columns[0]?.id === ALL_LEVELS_COLUMN_ID
    ? `${words} divider`.trim()
    : words;
}

function SpacerRow({ height }: { readonly height: number }): React.JSX.Element {
  return (
    <tr aria-hidden="true" className="router-sheet-spacer" style={{ height }}>
      <td colSpan={999} />
    </tr>
  );
}

interface RoutesSheetRowProps {
  readonly address: number;
  readonly rowIndex: number;
  /** The sheet's last row: the lanes' bottom edge. */
  readonly last: boolean;
  readonly name: string | null;
  readonly row: RouterDestinationRow | undefined;
  readonly columns: readonly RoutesSheetColumn[];
  readonly labels: ReadonlyMap<number, string | null>;
  readonly editable: boolean;
  readonly unassignedRoutable: boolean;
  readonly overlay: Overlay;
  readonly overlayRevision: string;
  readonly refused: SheetRefusal | null;
}

const RoutesSheetRow = memo(
  function RoutesSheetRow({
    address,
    rowIndex,
    last,
    name,
    row,
    columns,
    labels,
    editable,
    unassignedRoutable,
    overlay,
    refused,
  }: RoutesSheetRowProps): React.JSX.Element {
    return (
      <tr role="row" aria-rowindex={rowIndex}>
        <th
          role="rowheader"
          scope="row"
          className="router-sheet-gutter"
          data-hubble-row-number
          data-hubble-frozen
          data-hubble-row-selects={columns[0]?.id}
        >
          {address}
        </th>
        {/* The Destinations lane's one cell: the page's own, not a cell of the sheet, so Hubble
            draws the lane's plane on it and tints it in the selected row and a range. It heads its
            row (role="rowheader"), so under the pointer it stays on the plane: nothing in it can
            be changed (decision 21). It and the row number stand for the row's first source
            cell that is drawn (data-hubble-row-selects): a press on either selects that cell,
            with Shift and Command as on the cell, so one pick changes several destinations
            (decision 22). */}
        <td
          role="rowheader"
          className="router-sheet-name"
          data-hubble-row-selects={columns[0]?.id}
          {...{
            [SPREADSHEET_LANE_ATTRIBUTES.cell]: last ? "start end bottom" : "start end",
          }}
          data-hubble-frozen="edge"
          data-hubble-tip={name ?? undefined}
        >
          <span className="router-sheet-name-text">{name ?? ""}</span>
        </td>
        <td aria-hidden="true" {...{ [SPREADSHEET_LANE_ATTRIBUTES.gap]: "" }} />
        {columns.map((column, index) => {
          const cell = routesSheetCell(
            column,
            (level) => row?.routes.get(level),
            (level) => overlay(address, level),
            unassignedRoutable,
          );
          const typed = refusedCell(refused, String(address), column.id)?.value;
          return (
            <td
              key={column.id}
              role="gridcell"
              aria-readonly={
                !editable || (cell.kind === "unknown" && !unassignedRoutable)
              }
              data-hubble-row={String(address)}
              data-hubble-column={column.id}
              {...{
                [SPREADSHEET_LANE_ATTRIBUTES.cell]: sourceLaneWords(
                  columns,
                  index,
                  last,
                ),
              }}
              data-route-phase={cell.phase ?? undefined}
              data-route-kind={cell.kind}
              data-hubble-tip={stagedCellReplaces(
                column,
                (level) => row?.routes.get(level),
                (level) => overlay(address, level),
                labels,
              )}
            >
              {typed !== undefined ? (
                typed
              ) : (
                <RouteCellText
                  cell={cell}
                  label={
                    cell.kind === "source"
                      ? (labels.get(cell.source) ?? null)
                      : null
                  }
                />
              )}
            </td>
          );
        })}
      </tr>
    );
  },
  (previous, next) =>
    previous.row === next.row &&
    previous.overlayRevision === next.overlayRevision &&
    previous.refused === next.refused &&
    previous.labels === next.labels &&
    previous.columns === next.columns &&
    previous.editable === next.editable &&
    previous.unassignedRoutable === next.unassignedRoutable &&
    previous.name === next.name &&
    previous.address === next.address &&
    previous.rowIndex === next.rowIndex &&
    previous.last === next.last,
);

function RouteCellText({
  cell,
  label,
}: {
  readonly cell: ReturnType<typeof routesSheetCell>;
  readonly label: string | null;
}): React.JSX.Element {
  // Hubble draws an empty cell's dash and writes "Mixed" itself.
  if (cell.kind === "unknown") return <span data-hubble-cell-empty />;
  if (cell.kind === "mixed") return <></>;
  return (
    <>
      {/* Hubble draws a number that leads a cell's words in its field-name grey. */}
      <span data-hubble-cell-number>{cell.source}</span>{" "}
      {label ?? ""}
    </>
  );
}
