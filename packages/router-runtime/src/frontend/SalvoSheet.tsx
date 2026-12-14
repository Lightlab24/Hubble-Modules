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

import type { Salvo, SalvoEdit, SalvoRow } from "../salvos.js";
import type { RouterSourceEntry } from "../page-contract.js";
import {
  destinationsLayoutsEqual,
  type DestinationsLayout,
} from "../destinations-layout.js";
import {
  ALL_LEVELS_COLUMN_ID,
  keptColumnIds,
  keptLevelsFromColumnIds,
  pickForSelection,
  routeCellKey,
  sourceChoices,
  sourcesFold,
  visibleSourceColumns,
  type RouteEditBatch,
  type RoutesSheetColumn,
} from "./routes-sheet-model.js";
import {
  failedCell,
  selectedSheetCells,
  SHEET_MARKS,
  useColumnGroup,
} from "./router-kit-adapter.js";
import type { MatrixFailure } from "./matrix-model.js";
import { onRecall, onRecallWords, type OnAir } from "./salvo-model.js";
import { uuid } from "./uuid.js";
import type { SalvoEditOutcome } from "./salvo-client.js";
import { refusedCell, sheetRefusal, type SheetRefusal } from "./sheet-refusal.js";

const OVERSCAN_ROWS = 8;
/** The destination column, typed like a source cell when the salvo has its own rows. */
const DESTINATION_COLUMN_ID = "dst";
/** The Destinations lane's columns, as the kit's lane header names them. */
const NAME_COLUMN: SpreadsheetColumn = { id: "name", label: "Name" };
const ON_RECALL_COLUMN: SpreadsheetColumn = { id: "on-recall", label: "On Recall" };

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

/** Why a cell's route failed on the last Recall, or null. */
function cellFailure(
  column: RoutesSheetColumn,
  destination: number | null,
  failures: ReadonlyMap<string, MatrixFailure>,
): string | null {
  if (destination === null) return null;
  for (const level of column.levels) {
    const failure = failures.get(routeCellKey(destination, level));
    if (failure !== undefined) return failure.reason;
  }
  return null;
}

export interface SalvoSheetProps {
  /** Every column of the In salvo lane: All and each level, or a one-level router's Source. */
  readonly columns: readonly RoutesSheetColumn[];
  /** The In salvo lane folded, and the levels it keeps: the Destinations view's own layout. */
  readonly layout: DestinationsLayout;
  readonly onLayoutChange: (layout: DestinationsLayout) => void;
  readonly destinations: readonly {
    readonly address: number;
    readonly label: string | null;
  }[];
  /** Applies the edits, or gives back why a value was not taken (salvo-client.ts). */
  readonly edit: (edits: readonly SalvoEdit[]) => SalvoEditOutcome;
  readonly mode: SalvoSheetMode;
  /** A piece of Hubble's kit could not start: a failure. */
  readonly onError: (message: string) => void;
  /**
   * A gesture the sheet did not take, for the view's last line; null once a gesture is taken.
   * Never a toast: the refused cells keep what was typed, red, with this reason.
   */
  readonly onRefusal: (reason: string | null) => void;
  readonly salvo: Salvo;
  readonly search: string | null;
  readonly sourceLabels: ReadonlyMap<number, string | null>;
  readonly sources: readonly RouterSourceEntry[];
  /** The source on air now, by destination and level. */
  readonly live: OnAir;
  /** Changes whenever `live` would answer differently. */
  readonly liveRevision: unknown;
  /** Destinations the router has locked: Recall leaves them. */
  readonly locked: ReadonlySet<number>;
  /** Routes the last Recall could not send, by destination and level. */
  readonly failures: ReadonlyMap<string, MatrixFailure>;
  /**
   * A window 480px wide or less: no room for On Recall beside the name and the levels, so the
   * column goes and its words are the name's tip.
   */
  readonly compact: boolean;
  /** The empty element in the sheet's toolbar where Hubble draws its zoom control. */
  readonly zoomSlot: RefObject<HTMLElement | null>;
}

/**
 * A salvo as the Destinations view: the same kit lanes as Routes. Lane "Destinations" (the name,
 * and what Recall does there) stays put on a sideways pan; lane "In salvo" holds All and a column
 * per level and folds like Routes. A cell holds what the salvo routes there; an empty cell leaves
 * that level alone. Editing saves at once and never reaches the router.
 */
export function SalvoSheet({
  columns: allColumns,
  layout,
  onLayoutChange,
  destinations,
  edit,
  mode,
  onError,
  onRefusal,
  salvo,
  search,
  sourceLabels,
  sources,
  live,
  liveRevision,
  locked,
  failures,
  compact,
  zoomSlot,
}: SalvoSheetProps): React.JSX.Element {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLTableElement | null>(null);
  const destinationsSlot = useRef<HTMLSpanElement | null>(null);
  const salvoSlot = useRef<HTMLSpanElement | null>(null);
  const columns = useMemo(
    () => visibleSourceColumns(allColumns, layout),
    [allColumns, layout],
  );
  const folds = sourcesFold(allColumns);
  const levelCount = allColumns.filter(({ id }) => id !== ALL_LEVELS_COLUMN_ID).length;
  // Hubble draws a sheet row; the spacers and the window of drawn rows follow its height.
  const rowHeight = useSheetRowHeight(gridRef, 'tbody > tr[role="row"]');
  const controlsRef = useRef<SpreadsheetControls | null>(null);
  const [firstVisible, setFirstVisible] = useState(0);
  const [viewportRows, setViewportRows] = useState(40);
  // The last gesture, if it was not taken: its cells keep what was typed, red, with the reason.
  // It belongs to the salvo it was typed into.
  const [refusedIn, setRefused] = useState<{
    readonly salvoId: string;
    readonly refusal: SheetRefusal;
  } | null>(null);
  const refused = refusedIn?.salvoId === salvo.id ? refusedIn.refusal : null;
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

  const routed = salvo.rows.filter(
    ({ destination, routes }) => destination !== null && routes.length > 0,
  ).length;
  useColumnGroup(
    destinationsSlot,
    {
      id: "destinations",
      label: "Destinations",
      subLabel: `${String(routed)} in the salvo`,
      columns: compact ? [NAME_COLUMN] : [NAME_COLUMN, ON_RECALL_COLUMN],
      expanded: true,
      // Its columns are always shown, so it has no collapse box.
      collapsedColumnIds: compact ? [NAME_COLUMN.id] : [NAME_COLUMN.id, ON_RECALL_COLUMN.id],
    },
    () => undefined,
    onError,
  );
  const salvoGroup: SpreadsheetColumnGroup = {
    id: "in-salvo",
    label: "In salvo",
    ...(folds && !layout.sourcesFolded ? { subLabel: `${String(levelCount)} levels` } : {}),
    columns: allColumns.map(({ id, label }) => ({ id, label })),
    expanded: !layout.sourcesFolded || !folds,
    collapsedColumnIds: folds
      ? keptColumnIds(allColumns, layout)
      : allColumns.map(({ id }) => id),
    separate: true,
  };
  useColumnGroup(
    salvoSlot,
    salvoGroup,
    (next) => {
      if (!folds) return;
      const changed: DestinationsLayout = {
        sourcesFolded: !next.expanded,
        keptLevels: keptLevelsFromColumnIds(allColumns, next.collapsedColumnIds),
      };
      if (!destinationsLayoutsEqual(changed, layout)) onLayoutChange(changed);
    },
    onError,
  );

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
                name.normalize("NFKC").toLocaleLowerCase("en-US").includes(search))),
        );
  }, [destinationNames, destinations, mode, salvo, search]);

  const rowIds = useMemo(() => rows.map(({ id }) => id), [rows]);
  // A key on a row scrolled out of the drawn rows: scroll so it is drawn (revealCell), and follow
  // the cell an arrow key moves to (onSelection).
  const follow = useSheetRowFollow({ viewport: viewportRef, grid: gridRef, rowIds, rowSize: rowHeight * laid });
  // As on the Routes sheet, + counts up through the numbers and − counts down, here for
  // destinations as well as sources; C copies.
  const hostColumns = useMemo<readonly SpreadsheetColumn[]>(
    () => [
      ...(mode === "salvo"
        ? [{ id: DESTINATION_COLUMN_ID, label: "Destination", fill: "series" as const }]
        : []),
      ...columns.map(({ id, label }) => ({ id, label, fill: "series" as const })),
    ],
    [columns, mode],
  );
  const choices = useMemo(
    () => sourceChoices(sources.map(({ address, label }) => ({ address, label }))),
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

  const latest = useRef({
    rows,
    rowIds,
    hostColumns,
    columns,
    choices,
    destinationChoices,
    salvo,
    mode,
    sourceLabels,
    destinationNames,
    failures,
    edit,
    onError,
    onRefusal,
    refused,
  });
  useLayoutEffect(() => {
    latest.current = {
      rows,
      rowIds,
      hostColumns,
      columns,
      choices,
      destinationChoices,
      salvo,
      mode,
      sourceLabels,
      destinationNames,
      failures,
      edit,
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
      // Hubble writes "Mixed" where a salvo's levels differ, and a failed route's reason.
      cellStates: true,
      getRows: () => latest.current.rowIds,
      revealCell: follow.revealCell,
      onSelection: follow.onSelection,
      getColumns: () => latest.current.hostColumns,
      getCell: ({ rowId, columnId }): SpreadsheetCell | null => {
        const current = latest.current;
        const row = current.rows.find(({ id }) => id === rowId);
        if (row === undefined) return null;
        // A value the salvo did not take: what was typed stays, with why.
        const refusedHere = refusedCell(current.refused, rowId, columnId);
        if (columnId === DESTINATION_COLUMN_ID)
          return {
            value: row.destination === null ? "" : String(row.destination),
            readOnly: false,
            choices: current.destinationChoices,
            ...refusedHere,
          };
        const column = current.columns.find(({ id }) => id === columnId);
        if (column === undefined) return null;
        const cell = salvoCell(column, row.salvoRow);
        const failure = cellFailure(column, row.destination, current.failures);
        return {
          value: cell.kind === "source" ? String(cell.source) : "",
          // A salvo is saved data: it can be edited with the router away.
          readOnly: false,
          choices: current.choices,
          ...(cell.kind === "mixed" && refusedHere?.value === undefined ? { mixed: true } : {}),
          ...(failure === null ? {} : failedCell(failure)),
          ...refusedHere,
        };
      },
      onEdit: (batch) => {
        const current = latest.current;
        // One pick while several cells are selected goes into every selected destination: in a
        // level column it sets that level, in the destination column it sets the destination.
        const picked = batch.edits[0]?.columnId;
        const selected = selectedSheetCells(controlsRef.current, gridRef.current).filter(
          ({ columnId }) => (columnId === DESTINATION_COLUMN_ID) === (picked === DESTINATION_COLUMN_ID),
        );
        const gesture =
          picked === DESTINATION_COLUMN_ID ? batch : pickForSelection(batch, selected);
        // Refused: nothing changed and nothing failed, so no toast. The cells say it.
        const refuse = (reason: string): void => {
          const refusal = sheetRefusal(reason, gesture);
          setRefused({ salvoId: current.salvo.id, refusal });
          current.onRefusal(refusal.reason);
        };
        const result = salvoEditsFromSheet(
          gesture,
          {
            salvo: current.salvo,
            rows: current.rows,
            columns: current.columns,
            isSource: (source) => current.sourceLabels.has(source),
            isDestination: (destination) => current.destinationNames.has(destination),
          },
        );
        if (typeof result === "string") {
          refuse(result);
          return;
        }
        const outcome: SalvoEditOutcome =
          result.length > 0 ? current.edit(result) : { applied: true };
        if (!outcome.applied && outcome.refused !== null) refuse(outcome.refused);
        else {
          setRefused(null);
          current.onRefusal(null);
        }
      },
      // Hubble's sheet did not take a paste, a fill or a selection. It is said on the last line,
      // with the sheet named, and is no failure of the salvo.
      onError: (error) => {
        latest.current.onRefusal(`Salvo sheet: ${error.message}`);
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
  }, [start, end, rowIds, hostColumns, salvo, failures, refused]);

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
        setFirstVisible(Math.floor(event.currentTarget.scrollTop / (rowHeight * laid)));
      }}
    >
      <table
        ref={gridRef}
        className="router-sheet router-lanes-sheet router-salvo-sheet"
        data-hubble-sheet
        {...{ [SPREADSHEET_LANE_ATTRIBUTES.grid]: "" }}
        {...SHEET_MARKS}
        role="grid"
        aria-label={`${salvo.name} routes`}
        aria-rowcount={rows.length + 2}
        aria-colcount={columns.length + (compact ? 2 : 3)}
        data-mode={mode}
      >
        <colgroup>
          <col className="router-sheet-gutter-column" />
          <col className="router-sheet-name-column" />
          {compact ? null : <col className="router-salvo-on-recall-column" />}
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
              className="router-sheet-name router-salvo-destinations-lane"
              data-hubble-lane-header
              {...{ [lane]: "start end top" }}
              data-hubble-pinned
              data-hubble-frozen="edge"
              colSpan={compact ? 1 : 2}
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
              <span ref={salvoSlot} />
            </th>
          </tr>
          <tr role="row" aria-rowindex={2} className="router-sheet-column-names">
            <th
              role="columnheader"
              className="router-sheet-name"
              data-hubble-column-heading
              data-hubble-column={mode === "salvo" ? DESTINATION_COLUMN_ID : undefined}
              {...{ [lane]: compact ? "start end" : "start" }}
              data-hubble-pinned
              data-hubble-frozen={compact ? "edge" : ""}
            >
              Name
            </th>
            {compact ? null : (
              <th
                role="columnheader"
                className="router-salvo-on-recall"
                data-hubble-column-heading
                {...{ [lane]: "end" }}
                data-hubble-pinned
                data-hubble-frozen="edge"
              >
                On Recall
              </th>
            )}
            <th aria-hidden="true" {...gap} data-hubble-pinned />
            {columns.map(({ id, label }, index) => (
              <th
                key={id}
                role="columnheader"
                data-hubble-column-heading
                data-hubble-column={id}
                {...{ [lane]: salvoLaneWords(columns, index, false) }}
                data-hubble-pinned
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {start > 0 ? <SpacerRow height={start * rowHeight} /> : null}
          {rows.slice(start, end).map((row, offset) => {
            const status = onRecall(row.salvoRow, live, locked);
            const firstLevel = row.salvoRow?.routes[0]?.level;
            const stays =
              status === "locked" && row.destination !== null && firstLevel !== undefined
                ? live(row.destination, firstLevel)
                : null;
            return (
              <SalvoSheetRow
                key={row.id}
                columns={columns}
                mode={mode}
                row={row}
                rowIndex={start + offset + 3}
                last={start + offset === lastRow}
                compact={compact}
                salvoRow={row.salvoRow}
                sourceLabels={sourceLabels}
                onRecallText={onRecallWords(
                  status,
                  typeof stays === "number"
                    ? sourceLabels.get(stays)?.trim() || String(stays)
                    : null,
                )}
                onRecallState={status}
                failures={failures}
                refused={refused}
                liveRevision={liveRevision}
              />
            );
          })}
          {end < rows.length ? (
            <SpacerRow height={(rows.length - end) * rowHeight} />
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

/** Where an In salvo lane cell sits: the lane's ends, and the faint divider after All. */
function salvoLaneWords(
  columns: readonly RoutesSheetColumn[],
  index: number,
  bottom: boolean,
): string {
  const words = spreadsheetLaneCell({ column: index, columns: columns.length, bottom });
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

const SalvoSheetRow = memo(function SalvoSheetRow({
  columns,
  mode,
  row,
  rowIndex,
  last,
  compact,
  salvoRow,
  sourceLabels,
  onRecallText,
  onRecallState,
  failures,
  refused,
}: {
  readonly columns: readonly RoutesSheetColumn[];
  readonly mode: SalvoSheetMode;
  readonly row: SheetRow;
  readonly rowIndex: number;
  readonly last: boolean;
  readonly compact: boolean;
  readonly salvoRow: SalvoRow | undefined;
  readonly sourceLabels: ReadonlyMap<number, string | null>;
  readonly onRecallText: string;
  readonly onRecallState: string | null;
  readonly failures: ReadonlyMap<string, MatrixFailure>;
  /** The last gesture, if the salvo did not take it: its cells show what was typed. */
  readonly refused: SheetRefusal | null;
  readonly liveRevision: unknown;
}): React.JSX.Element {
  const lane = SPREADSHEET_LANE_ATTRIBUTES.cell;
  const bottom = last ? " bottom" : "";
  // Compact, the name's cell is the lane's both ends, and says what Recall does there.
  const nameEnds = compact ? `start end${bottom}` : `start${bottom}`;
  const nameFrozen = compact ? "edge" : "";
  const typedDestination = refusedCell(refused, row.id, DESTINATION_COLUMN_ID);
  return (
    <tr role="row" aria-rowindex={rowIndex}>
      {/* The row number, and the name on All, stand for the row's first In salvo cell that is
          drawn (data-hubble-row-selects): a press on either selects that cell, with Shift and
          Command as on the cell (decision 22). In salvo the name is a cell of the sheet itself. */}
      <th
        role="rowheader"
        scope="row"
        className="router-sheet-gutter"
        data-hubble-row-number
        data-hubble-frozen
        data-hubble-row-selects={columns[0]?.id}
      >
        {row.number}
      </th>
      {mode === "salvo" ? (
        // In salvo, a row is the salvo's own: its destination is typed like a source.
        <td
          role="gridcell"
          className="router-sheet-name"
          data-hubble-row={row.id}
          data-hubble-column={DESTINATION_COLUMN_ID}
          {...{ [lane]: nameEnds }}
          data-hubble-frozen={nameFrozen}
          data-hubble-tip={
            typedDestination !== null
              ? undefined
              : row.destination === null
                ? "Type a destination's number or name"
                : withRecall(row.name, compact ? onRecallText : "")
          }
        >
          {typedDestination?.value !== undefined ? (
            typedDestination.value
          ) : row.destination === null ? (
            <span data-hubble-cell-empty />
          ) : (
            <>
              <span data-hubble-cell-number>{row.destination}</span> {row.name ?? ""}
            </>
          )}
        </td>
      ) : (
        // The page's own cell, not a cell of the sheet: Hubble draws the lane's plane on it.
        <td
          role="rowheader"
          className="router-sheet-name"
          data-hubble-row-selects={columns[0]?.id}
          {...{ [lane]: nameEnds }}
          data-hubble-frozen={nameFrozen}
          data-hubble-tip={withRecall(row.name, compact ? onRecallText : "")}
        >
          <span className="router-sheet-name-text">{row.name ?? ""}</span>
        </td>
      )}
      {compact ? null : (
        <td
          role="gridcell"
          aria-readonly="true"
          className="router-salvo-on-recall"
          {...{ [lane]: `end${bottom}` }}
          data-hubble-frozen="edge"
          data-state={onRecallState ?? undefined}
          data-hubble-tip={onRecallText === "" ? undefined : onRecallText}
        >
          <span className="router-sheet-name-text">{onRecallText}</span>
        </td>
      )}
      <td aria-hidden="true" {...{ [SPREADSHEET_LANE_ATTRIBUTES.gap]: "" }} />
      {columns.map((column, index) => {
        const cell = salvoCell(column, salvoRow);
        const failed = cellFailure(column, row.destination, failures) !== null;
        const typed = refusedCell(refused, row.id, column.id)?.value;
        return (
          <td
            key={column.id}
            role="gridcell"
            aria-readonly="false"
            data-hubble-row={row.id}
            data-hubble-column={column.id}
            {...{ [lane]: salvoLaneWords(columns, index, last) }}
            data-route-phase={failed ? "failed" : undefined}
            data-route-kind={cell.kind === "empty" ? undefined : cell.kind}
          >
            {typed !== undefined ? (
              typed
            ) : cell.kind === "mixed" ? null : cell.kind === "source" ? (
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

/** A name's tip, with what Recall does there when On Recall isn't shown. */
function withRecall(name: string | null, recall: string): string | undefined {
  const parts = [name ?? "", recall].filter((part) => part !== "");
  return parts.length === 0 ? undefined : parts.join(" · ");
}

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
  const changes: Extract<SalvoEdit, { type: "set-sources" }>["changes"][number][] = [];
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
    if (text === "") {
      changes.push({ target, levels: column.levels, source: null });
      continue;
    }
    const source = /^\d+$/u.test(text) ? Number(text) : Number.NaN;
    if (!input.isSource(source))
      return "Those values aren't sources on this router, so nothing changed.";
    changes.push({ target, levels: column.levels, source });
  }
  return [
    ...destinations,
    ...(changes.length > 0
      ? [{ type: "set-sources" as const, salvoId: input.salvo.id, changes }]
      : []),
  ];
}
