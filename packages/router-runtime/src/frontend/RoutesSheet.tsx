import {
  mountSpreadsheetControls,
  type SpreadsheetCell,
  type SpreadsheetColumn,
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
import { useSheetViewport } from "./sheet-viewport.js";

import type { RouterDestinationRow, RouterState } from "./router-state.js";
import {
  routesSheetCell,
  stagedCellReplaces,
  type RouteCellOverlay,
  type RouteEditBatch,
  type RoutesSheetColumn,
} from "./routes-sheet-model.js";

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
  readonly columns: readonly RoutesSheetColumn[];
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
  readonly onError: (message: string) => void;
  /** The empty element in the sheet's toolbar where Hubble draws its zoom control. */
  readonly zoomSlot: RefObject<HTMLElement | null>;
}

/**
 * Hubble supplies selection, keyboard handling and the type-to-search source
 * list; this package owns the cells, their data and what a pick does.
 */
export function RoutesSheet({
  state,
  columns,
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
  zoomSlot,
}: RoutesSheetProps): React.JSX.Element {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLTableElement | null>(null);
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

  const rowIds = useMemo(
    () => rows.map(({ address }) => String(address)),
    [rows],
  );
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
        return {
          value: cell.kind === "source" ? String(cell.source) : "",
          readOnly:
            !current.editable ||
            (cell.kind === "unknown" && !current.unassignedRoutable),
          choices: current.choices,
          // Levels that hold different sources: Hubble writes "Mixed".
          ...(cell.kind === "mixed" ? { mixed: true } : {}),
          // Typed here and held for Take is Not sent; on its way to the router is sending.
          ...(cell.phase === "staged"
            ? { notSent: true }
            : cell.phase !== null && cell.phase !== undefined
              ? { sending: true }
              : {}),
        };
      },
      onEdit: (batch) => {
        latest.current.onEdit(batch);
      },
      onError: (error) => {
        latest.current.onError(error.message);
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
  }, []);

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
  }, [start, end, rowIds, columns, editable, overlayRevision]);

  const visibleRows = useMemo(() => rows.slice(start, end), [end, rows, start]);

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
      <table
        ref={gridRef}
        className="router-sheet"
        data-hubble-sheet
        role="grid"
        aria-label="Routes"
        aria-rowcount={rows.length + 1}
        aria-colcount={columns.length + 2}
        data-editable={editable}
      >
        <colgroup>
          <col className="router-sheet-gutter-column" />
          <col className="router-sheet-name-column" />
          {columns.map(({ id }) => (
            <col key={id} className="router-sheet-route-column" />
          ))}
        </colgroup>
        <thead>
          <tr role="row" aria-rowindex={1}>
            <th
              role="columnheader"
              className="router-sheet-gutter"
              data-hubble-corner
              data-hubble-pinned
              data-hubble-frozen
              aria-label="Number"
            />
            <th
              role="columnheader"
              className="router-sheet-name"
              data-hubble-column-heading="start"
              data-hubble-pinned
              data-hubble-frozen="edge"
            >
              DST
            </th>
            {columns.map(({ id, label }, index) => (
              <th
                key={id}
                role="columnheader"
                data-hubble-column-heading={
                  index === columns.length - 1 ? "end" : ""
                }
                data-hubble-column={id}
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
              rowIndex={start + offset + 2}
              name={state.destinations.get(address)?.label ?? label}
              row={state.destinations.get(address)}
              columns={columns}
              labels={labels}
              editable={editable}
              unassignedRoutable={unassignedRoutable}
              overlay={overlay}
              overlayRevision={overlayRevision}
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
  readonly name: string | null;
  readonly row: RouterDestinationRow | undefined;
  readonly columns: readonly RoutesSheetColumn[];
  readonly labels: ReadonlyMap<number, string | null>;
  readonly editable: boolean;
  readonly unassignedRoutable: boolean;
  readonly overlay: Overlay;
  readonly overlayRevision: string;
}

const RoutesSheetRow = memo(
  function RoutesSheetRow({
    address,
    rowIndex,
    name,
    row,
    columns,
    labels,
    editable,
    unassignedRoutable,
    overlay,
  }: RoutesSheetRowProps): React.JSX.Element {
    return (
      <tr role="row" aria-rowindex={rowIndex}>
        <th
          role="rowheader"
          scope="row"
          className="router-sheet-gutter"
          data-hubble-row-number
          data-hubble-frozen
        >
          {address}
        </th>
        <th
          role="rowheader"
          className="router-sheet-name"
          data-hubble-row-number
          data-hubble-frozen="edge"
          data-hubble-tip={name ?? undefined}
        >
          <span className="router-sheet-name-text">{name ?? ""}</span>
        </th>
        {columns.map((column) => {
          const cell = routesSheetCell(
            column,
            (level) => row?.routes.get(level),
            (level) => overlay(address, level),
            unassignedRoutable,
          );
          return (
            <td
              key={column.id}
              role="gridcell"
              aria-readonly={
                !editable || (cell.kind === "unknown" && !unassignedRoutable)
              }
              data-hubble-row={String(address)}
              data-hubble-column={column.id}
              data-route-phase={cell.phase ?? undefined}
              data-route-kind={cell.kind}
              data-hubble-tip={stagedCellReplaces(
                column,
                (level) => row?.routes.get(level),
                (level) => overlay(address, level),
                labels,
              )}
            >
              <RouteCellText
                cell={cell}
                label={
                  cell.kind === "source"
                    ? (labels.get(cell.source) ?? null)
                    : null
                }
              />
            </td>
          );
        })}
      </tr>
    );
  },
  (previous, next) =>
    previous.row === next.row &&
    previous.overlayRevision === next.overlayRevision &&
    previous.labels === next.labels &&
    previous.columns === next.columns &&
    previous.editable === next.editable &&
    previous.unassignedRoutable === next.unassignedRoutable &&
    previous.name === next.name &&
    previous.address === next.address &&
    previous.rowIndex === next.rowIndex,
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
