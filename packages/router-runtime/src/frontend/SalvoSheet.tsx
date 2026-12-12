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

import type { Salvo, SalvoEdit, SalvoRow } from "../salvos.js";
import type { RouterSourceEntry } from "../page-contract.js";
import type { RouterState } from "./router-state.js";
import {
  sourceChoices,
  type RouteEditBatch,
  type RoutesSheetColumn,
} from "./routes-sheet-model.js";
import { uuid } from "./uuid.js";

const OVERSCAN_ROWS = 8;
/** The destination column, typed like a source cell when the salvo has its own rows. */
const DESTINATION_COLUMN_ID = "dst";

/** All: every router destination. In salvo: only the salvo's rows, set up or not. */
export type SalvoSheetMode = "all" | "salvo";

interface SheetRow {
  readonly id: string;
  /** The gutter: the destination's address on All, the row number In salvo. */
  readonly number: number;
  readonly destination: number | null;
  readonly name: string | null;
  readonly salvoRow: SalvoRow | undefined;
}

type SalvoCell =
  | { readonly kind: "empty" }
  | { readonly kind: "mixed" }
  | { readonly kind: "source"; readonly source: number };

function salvoCell(
  column: RoutesSheetColumn,
  row: SalvoRow | undefined,
): SalvoCell {
  const sources = new Set<number | undefined>(
    column.levels.map(
      (level) => row?.routes.find((route) => route.level === level)?.source,
    ),
  );
  if (sources.size === 1) {
    const [source] = sources;
    return source === undefined ? { kind: "empty" } : { kind: "source", source };
  }
  return { kind: "mixed" };
}

/**
 * A salvo as a spreadsheet: the Routes sheet's look and keys, where a cell
 * holds what the salvo routes there and an empty cell leaves that level alone.
 */
export function SalvoSheet({
  columns,
  destinations,
  edit,
  mode,
  onError,
  salvo,
  search,
  sourceLabels,
  sources,
  state,
  zoomSlot,
}: {
  readonly columns: readonly RoutesSheetColumn[];
  readonly destinations: readonly {
    readonly address: number;
    readonly label: string | null;
  }[];
  readonly edit: (edits: readonly SalvoEdit[]) => boolean;
  readonly mode: SalvoSheetMode;
  readonly onError: (message: string) => void;
  readonly salvo: Salvo;
  readonly search: string | null;
  readonly sourceLabels: ReadonlyMap<number, string | null>;
  readonly sources: readonly RouterSourceEntry[];
  readonly state: RouterState;
  /** The empty element in the sheet's toolbar where Hubble draws its zoom control. */
  readonly zoomSlot: RefObject<HTMLElement | null>;
}): React.JSX.Element {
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
    name: "salvo",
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

  const destinationNames = useMemo(
    () => new Map(destinations.map(({ address, label }) => [address, label])),
    [destinations],
  );
  const rows = useMemo<readonly SheetRow[]>(() => {
    const byDestination = new Map(
      salvo.rows.flatMap((row) =>
        row.destination === null ? [] : [[row.destination, row] as const],
      ),
    );
    const all: readonly SheetRow[] =
      mode === "all"
        ? destinations.map(({ address, label }) => ({
            id: `d:${String(address)}`,
            number: address,
            destination: address,
            name: label,
            salvoRow: byDestination.get(address),
          }))
        : salvo.rows.map((row, index) => ({
            id: `r:${row.id}`,
            number: index + 1,
            destination: row.destination,
            name:
              row.destination === null
                ? null
                : (destinationNames.get(row.destination) ?? null),
            salvoRow: row,
          }));
    return search === null
      ? all
      : all.filter(
          ({ destination, name }) =>
            destination !== null &&
            (String(destination).includes(search) ||
              (name !== null &&
                name
                  .normalize("NFKC")
                  .toLocaleLowerCase("en-US")
                  .includes(search))),
        );
  }, [destinationNames, destinations, mode, salvo, search]);

  const rowIds = useMemo(() => rows.map(({ id }) => id), [rows]);
  // As on the Routes sheet, + counts up through the numbers and − counts down, here for
  // destinations as well as sources; C copies. A Hubble without
  // module-spreadsheet-choice-series-v1 copies under every handle.
  const hostColumns = useMemo<readonly SpreadsheetColumn[]>(
    () => [
      ...(mode === "salvo"
        ? [{ id: DESTINATION_COLUMN_ID, label: "DST", fill: "series" as const }]
        : []),
      ...columns.map(({ id, label }) => ({
        id,
        label,
        fill: "series" as const,
      })),
    ],
    [columns, mode],
  );
  const choices = useMemo(
    () =>
      sourceChoices(
        sources.map(({ address, label }) => ({ address, label })),
      ),
    [sources],
  );
  const destinationChoices = useMemo(
    () =>
      destinations.map(({ address, label }) => ({
        value: String(address),
        label: `${String(address)} — ${label || "Unlabeled"}`,
      })),
    [destinations],
  );
  // A salvo is saved data: it can be edited with the router away.
  const editable = true;

  const latest = useRef({
    rows,
    rowIds,
    hostColumns,
    columns,
    choices,
    destinationChoices,
    editable,
    salvo,
    mode,
    sourceLabels,
    destinationNames,
    edit,
    onError,
  });
  useLayoutEffect(() => {
    latest.current = {
      rows,
      rowIds,
      hostColumns,
      columns,
      choices,
      destinationChoices,
      editable,
      salvo,
      mode,
      sourceLabels,
      destinationNames,
      edit,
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
      // Hubble draws each cell's state, and "Mixed" where a salvo's levels differ.
      cellStates: true,
      getRows: () => latest.current.rowIds,
      getColumns: () => latest.current.hostColumns,
      getCell: ({ rowId, columnId }): SpreadsheetCell | null => {
        const current = latest.current;
        const row = current.rows.find(({ id }) => id === rowId);
        if (row === undefined) return null;
        if (columnId === DESTINATION_COLUMN_ID)
          return {
            value: row.destination === null ? "" : String(row.destination),
            readOnly: !current.editable,
            choices: current.destinationChoices,
          };
        const column = current.columns.find(({ id }) => id === columnId);
        if (column === undefined) return null;
        const cell = salvoCell(column, row.salvoRow);
        return {
          value: cell.kind === "source" ? String(cell.source) : "",
          readOnly: !current.editable,
          choices: current.choices,
          ...(cell.kind === "mixed" ? { mixed: true } : {}),
        };
      },
      onEdit: (batch) => {
        const current = latest.current;
        const result = salvoEditsFromSheet(batch, {
          salvo: current.salvo,
          rows: current.rows,
          columns: current.columns,
          isSource: (source) => current.sourceLabels.has(source),
          isDestination: (destination) =>
            current.destinationNames.has(destination),
        });
        if (typeof result === "string") current.onError(result);
        else if (result.length > 0) current.edit(result);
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
            `Salvo sheet unavailable: ${error instanceof Error ? error.message : String(error)}`,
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
    return () => observer.disconnect();
  }, [rowHeight, laid]);

  // A new search or view starts at the top.
  useLayoutEffect(() => {
    if (viewportRef.current !== null) viewportRef.current.scrollTop = 0;
    setFirstVisible(0);
  }, [search, mode, salvo.id]);

  const start = Math.max(0, firstVisible - OVERSCAN_ROWS);
  const end = Math.min(rows.length, firstVisible + viewportRows + OVERSCAN_ROWS);

  useLayoutEffect(() => {
    controlsRef.current?.refresh();
  }, [start, end, rowIds, hostColumns, editable, salvo]);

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
        className="router-sheet router-salvo-sheet"
        data-hubble-sheet
        role="grid"
        aria-label={`${salvo.name} routes`}
        aria-rowcount={rows.length + 1}
        aria-colcount={columns.length + 2}
        data-editable={editable}
        data-mode={mode}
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
              data-hubble-column={
                mode === "salvo" ? DESTINATION_COLUMN_ID : undefined
              }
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
          {rows.slice(start, end).map((row, offset) => (
            <SalvoSheetRow
              key={row.id}
              columns={columns}
              mode={mode}
              row={row}
              rowIndex={start + offset + 2}
              salvoRow={row.salvoRow}
              sourceLabels={sourceLabels}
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

const SalvoSheetRow = memo(function SalvoSheetRow({
  columns,
  mode,
  row,
  rowIndex,
  salvoRow,
  sourceLabels,
}: {
  readonly columns: readonly RoutesSheetColumn[];
  readonly mode: SalvoSheetMode;
  readonly row: SheetRow;
  readonly rowIndex: number;
  readonly salvoRow: SalvoRow | undefined;
  readonly sourceLabels: ReadonlyMap<number, string | null>;
}): React.JSX.Element {
  return (
    <tr role="row" aria-rowindex={rowIndex}>
      <th
        role="rowheader"
        scope="row"
        className="router-sheet-gutter"
        data-hubble-row-number
        data-hubble-frozen
      >
        {row.number}
      </th>
      {mode === "salvo" ? (
        <td
          role="gridcell"
          className="router-sheet-name"
          data-hubble-row={row.id}
          data-hubble-column={DESTINATION_COLUMN_ID}
          data-hubble-frozen="edge"
          data-hubble-tip={
            row.destination === null
              ? "Type a destination's number or name"
              : (row.name ?? undefined)
          }
        >
          {row.destination === null ? (
            <span data-hubble-cell-empty />
          ) : (
            <>
              <span data-hubble-cell-number>{row.destination}</span>{" "}
              {row.name ?? ""}
            </>
          )}
        </td>
      ) : (
        <th
          role="rowheader"
          className="router-sheet-name"
          data-hubble-row-number
          data-hubble-frozen="edge"
          data-hubble-tip={row.name ?? undefined}
        >
          <span className="router-sheet-name-text">{row.name ?? ""}</span>
        </th>
      )}
      {columns.map((column) => {
        const cell = salvoCell(column, salvoRow);
        return (
          <td
            key={column.id}
            role="gridcell"
            aria-readonly="false"
            data-hubble-row={row.id}
            data-hubble-column={column.id}
            data-route-phase={cell.kind === "empty" ? undefined : "staged"}
            data-route-kind={cell.kind === "empty" ? undefined : cell.kind}
          >
            {cell.kind === "mixed" ? null : cell.kind === "source" ? (
              <>
                <span data-hubble-cell-number>{cell.source}</span>{" "}
                {sourceLabels.get(cell.source) ?? ""}
              </>
            ) : (
              <span data-hubble-cell-empty />
            )}
          </td>
        );
      })}
    </tr>
  );
});

/**
 * What a sheet gesture does to the salvo, or why nothing changed. A blank in a
 * paste or fill leaves its cell alone; Delete takes a level out.
 */
export function salvoEditsFromSheet(
  batch: RouteEditBatch,
  input: {
    readonly salvo: Salvo;
    readonly rows: readonly SheetRow[];
    readonly columns: readonly RoutesSheetColumn[];
    readonly isSource: (source: number) => boolean;
    readonly isDestination: (destination: number) => boolean;
  },
): readonly SalvoEdit[] | string {
  if (!["choice", "paste", "fill", "clear"].includes(batch.source))
    return "That change can't go into a salvo.";
  const columnsById = new Map(input.columns.map((column) => [column.id, column]));
  const rowsById = new Map(input.rows.map((row) => [row.id, row]));
  const destinations: SalvoEdit[] = [];
  const changes: Extract<SalvoEdit, { type: "set-sources" }>["changes"][number][] =
    [];
  for (const item of batch.edits) {
    const row = rowsById.get(item.rowId);
    if (row === undefined) continue;
    const text = item.value.trim();
    if (item.columnId === DESTINATION_COLUMN_ID) {
      if (!row.id.startsWith("r:")) continue;
      const rowId = row.id.slice(2);
      if (batch.source === "clear" || (text === "" && batch.source === "choice")) {
        destinations.push({
          type: "set-destination",
          salvoId: input.salvo.id,
          rowId,
          destination: null,
        });
        continue;
      }
      if (text === "") continue;
      const destination = /^\d+$/u.test(text) ? Number(text) : Number.NaN;
      if (!input.isDestination(destination))
        return `${text} isn't a destination on this router, so nothing changed.`;
      destinations.push({
        type: "set-destination",
        salvoId: input.salvo.id,
        rowId,
        destination,
      });
      continue;
    }
    const column = columnsById.get(item.columnId);
    if (column === undefined) continue;
    const target = row.id.startsWith("r:")
      ? { rowId: row.id.slice(2) }
      : row.destination === null
        ? null
        : { destination: row.destination, newRowId: uuid() };
    if (target === null) continue;
    if (batch.source === "clear") {
      changes.push({ target, levels: column.levels, source: null });
      continue;
    }
    if (text === "" && batch.source !== "choice") continue;
    const source = /^\d+$/u.test(text) ? Number(text) : Number.NaN;
    if (!input.isSource(source))
      return "Those values aren't sources on this router, so nothing changed.";
    changes.push({ target, levels: column.levels, source });
  }
  return [
    ...destinations,
    ...(changes.length > 0
      ? [
          {
            type: "set-sources" as const,
            salvoId: input.salvo.id,
            changes,
          },
        ]
      : []),
  ];
}
