import {
  mountSpreadsheetControls,
  type SpreadsheetCell,
  type SpreadsheetColumn,
  type SpreadsheetControls,
} from "@hubble/module-sdk/spreadsheet-controls";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { useSheetRowHeight } from "./drawn-row-height.js";
import { useSheetViewport, type RouterSheetName } from "./sheet-viewport.js";
import { pinnedStrip } from "./pinned-strip.js";
import "./names.css";

import type { RouterNameEntry, RouterNameLayout } from "../router-names.js";
import { levelLabel, type LevelNameForm } from "../level-names.js";
import {
  fieldValue,
  forecastName,
  stagedKey,
  useNames,
  type NameEdit,
  type NameField,
  type NameKind,
  type NamesModel,
  type NamesView,
} from "./names-client.js";
import {
  getTourSampleLevelNames,
  levelKey,
  useLevelNames,
  type LevelNamesStore,
  type LevelNamesView,
} from "./level-names-client.js";
import type { ConnectionView } from "./connection-view.js";
import {
  connectionHasLevels,
  createTourSampleLevelNames,
  createTourSampleNamesView,
  needsTourSampleNames,
  sampleLevelCountForConnection,
} from "./tour-mock-data.js";

const OVERSCAN_ROWS = 8;

/** A column of a names sheet: what it is called, and whether it can be typed in. */
interface NameColumn {
  readonly id: string;
  readonly label: string;
  readonly editable: boolean;
  /** A narrower column, such as a level's short name. */
  readonly narrow?: boolean;
}

/** What one cell shows and says. */
interface CellView {
  readonly value: string;
  readonly readOnly: boolean;
  readonly notSent?: boolean;
  readonly invalid?: string;
  readonly tip?: string;
  /** Typed, waiting to be sent. */
  readonly phase?: "staged" | "refused";
}

/** One row of a names sheet. */
interface SheetRow {
  readonly id: string;
  readonly number: number;
  readonly cells: Readonly<Record<string, CellView>>;
}

/** The router's columns. A KUMO shows the name Hubble joins from its two lines beside them. */
function routerColumns(layout: RouterNameLayout, editable: boolean): readonly NameColumn[] {
  switch (layout) {
    case "two-lines":
      return [
        { id: "line1", label: "Line 1", editable },
        { id: "line2", label: "Line 2", editable },
        { id: "joined", label: "On keys and lists", editable: false },
      ];
    case "name":
      return [{ id: "name", label: "Name", editable }];
    default:
      return [
        { id: "name", label: "Name", editable },
        { id: "description", label: "Description", editable },
      ];
  }
}

const LEVEL_COLUMNS: readonly NameColumn[] = [
  { id: "name", label: "Name", editable: true },
  { id: "short", label: "Short", editable: true, narrow: true },
];

/**
 * The router's own source and destination names, side by side, and on a router with levels
 * Hubble's names for them. Typing a router name holds a change; nothing reaches the router until
 * Rename on router, because a new name shows on every panel at once. A level name is Hubble's
 * own: it is saved in the workspace as it is typed.
 */
export function NamesWorkspace({
  connection,
  names,
  onFailure,
  searchField,
  tourActive = false,
}: {
  readonly connection?: ConnectionView | undefined;
  readonly names: NamesModel;
  readonly onFailure: ((message: string) => void) | undefined;
  /** The Router page's own search box, so both tabs search alike. */
  readonly searchField: (props: {
    readonly id: string;
    readonly label: string;
    readonly placeholder: string;
    readonly value: string;
    readonly onChange: (value: string) => void;
  }) => React.JSX.Element;
  /** True while the in-module Setup tour is active; displays read-only sample names when empty. */
  readonly tourActive?: boolean | undefined;
}): React.JSX.Element {
  const realView = useNames(names);
  const realLevels = useLevelNames(names.levels);
  useEffect(() => {
    void names.load();
    void names.levels.load();
  }, [names]);
  // A gesture Hubble's sheet did not take (a paste, a fill, a selection). Nothing failed, so it
  // is said on the last line until the next edit, never in a toast.
  const [sheetRefusal, setSheetRefusal] = useState<string | null>(null);

  const usingSampleNames = tourActive && needsTourSampleNames(realView);
  const view = useMemo(
    () =>
      usingSampleNames
        ? createTourSampleNamesView(
            connection ??
              ({
                type: "ross-ultrix-ogp",
                name: realView.router || "Ross Ultrix",
              } as ConnectionView),
          )
        : realView,
    [connection, realView, usingSampleNames],
  );

  const sampleLevelsActive =
    tourActive &&
    realLevels.names.size === 0 &&
    (realLevels.count > 1 ||
      (connection !== undefined && connectionHasLevels(connection)));
  const levels = useMemo<LevelNamesView>(() => {
    if (!sampleLevelsActive) return realLevels;
    const count =
      realLevels.count > 1
        ? realLevels.count
        : connection !== undefined
          ? sampleLevelCountForConnection(connection)
          : 16;
    const sampleMap =
      getTourSampleLevelNames() ?? createTourSampleLevelNames(count);
    return {
      loaded: true,
      count,
      names: sampleMap,
      saving: new Set(),
      refused: new Map(),
    };
  }, [connection, realLevels, sampleLevelsActive]);

  if (!view.loaded)
    return view.failure === null ? (
      <div className="router-page-state" data-hubble-state="loading" role="status">
        <span data-hubble-spinner />
        Reading the router's names
      </div>
    ) : (
      <div className="router-page-state">
        <div data-hubble-state="failed" role="alert">
          <div data-hubble-notice data-tone="failure">
            <strong data-hubble-notice-title>The router's names couldn't be read</strong>
            <p data-hubble-notice-body>{view.failure}</p>
            <div data-hubble-notice-actions>
              <button
                data-hubble-button="other"
                data-hubble-key="names-read-again"
                type="button"
                onClick={() => {
                  void names.load();
                }}
              >
                Try again
              </button>
            </div>
          </div>
        </div>
      </div>
    );

  const editable = !usingSampleNames && view.blocked === null && !view.sending;
  const columns = routerColumns(view.layout, editable);
  const count = view.changedCount;
  const showLevels = levels.count > 1;
  const stage = (edits: readonly NameEdit[]) => {
    if (usingSampleNames) return;
    setSheetRefusal(null);
    names.stage(edits);
  };
  return (
    <div
      className="router-workspace router-names-workspace"
      data-layout={view.layout}
      data-levels={showLevels ? "" : undefined}
    >
      {(["source", "destination"] as const).map((kind) => (
        <RouterNamesPane
          key={kind}
          kind={kind}
          view={view}
          columns={columns}
          onStage={stage}
          onFailure={onFailure}
          onRefusal={setSheetRefusal}
          searchField={searchField}
        />
      ))}
      {showLevels ? (
        <LevelsPane
          levels={levels}
          readOnlySample={sampleLevelsActive}
          store={names.levels}
          onFailure={onFailure}
          onRefusal={setSheetRefusal}
        />
      ) : null}
      <RenameBar view={view} names={names} count={count} sheetRefusal={sheetRefusal} />
    </div>
  );
}

/** The last line: what is typed, for which router, and the one control that reaches it. */
function RenameBar({
  count,
  names,
  sheetRefusal,
  view,
}: {
  readonly view: NamesView;
  readonly names: NamesModel;
  readonly count: number;
  /** A gesture a names sheet did not take, or null. */
  readonly sheetRefusal: string | null;
}): React.JSX.Element {
  const refused = view.refused.size;
  const words = (n: number) => `${String(n)} ${n === 1 ? "name" : "names"}`;
  const parts: string[] = [];
  let tone: "attention" | "failure" | undefined;
  if (view.sendFailure !== null) {
    parts.push(`Not renamed: ${view.sendFailure.reason}`);
    if (count > 0) parts.push(`${words(count)} not on the router`);
    tone = "failure";
  } else if (view.blocked !== null) {
    if (count > 0) parts.push(`${words(count)} changed`);
    parts.push(view.blocked);
    tone = count > 0 ? "attention" : undefined;
  } else if (count === 0) parts.push(view.sending ? "Renaming" : "No names changed");
  else parts.push(`${words(count)} changed`, "not on the router yet");
  if (refused > 0 && view.sendFailure === null) {
    parts.push(`${String(refused)} can't be sent`);
    tone ??= "attention";
  }
  if (sheetRefusal !== null) {
    parts.push(sheetRefusal);
    tone = "failure";
  }
  const sentence = [view.router, ...parts].filter((part) => part !== "").join(" · ");
  const unavailable =
    view.blocked ?? (count === 0 ? "No names changed" : undefined);
  return (
    <footer
      ref={pinnedStrip}
      className="router-action-bar"
      data-hubble-strip="actions"
      aria-label="Rename controls"
    >
      <button
        data-hubble-button="quiet"
        data-hubble-key="names-clear"
        type="button"
        data-hubble-tip={count + refused === 0 ? "No names changed" : undefined}
        disabled={count + refused === 0 || view.sending}
        onClick={() => names.clear()}
      >
        Clear changes
      </button>
      <span data-hubble-spacer />
      <span
        data-hubble-strip-text
        className="router-take-summary"
        data-tone={tone}
        role="status"
      >
        {sentence}
      </span>
      <button
        className="router-take-button"
        data-hubble-button="main"
        data-hubble-key="names-send"
        type="button"
        // Busy, not unavailable: the button keeps its look while the names go out.
        data-busy-verb="Renaming"
        aria-busy={view.sending ? "true" : undefined}
        data-hubble-count={count > 0 ? count : undefined}
        aria-label={
          count === 0
            ? "Rename on router"
            : `Rename ${String(count)} on ${view.router === "" ? "the router" : view.router}`
        }
        data-hubble-tip={view.sending ? undefined : unavailable}
        disabled={!view.sending && (count === 0 || view.blocked !== null)}
        onClick={() => {
          if (!view.sending) void names.send();
        }}
      >
        Rename on router
      </button>
    </footer>
  );
}

function routerCell(
  view: NamesView,
  kind: NameKind,
  entry: RouterNameEntry,
  column: NameColumn,
): CellView {
  if (column.id === "joined") {
    const now = forecastName(entry, view.layout, kind, view.staged);
    return {
      value: now,
      readOnly: true,
      ...(now !== entry.name
        ? { tip: `After Rename on router. Now: ${entry.name === "" ? "empty" : entry.name}` }
        : {}),
    };
  }
  const field = column.id as NameField;
  const key = stagedKey(kind, entry.address, field);
  const onRouter = fieldValue(entry, field);
  const refused = view.refused.get(key);
  if (refused !== undefined)
    return {
      value: refused.value,
      readOnly: !column.editable,
      invalid: refused.reason,
      phase: "refused",
      tip: `${refused.reason}. On the router: ${onRouter === "" ? "empty" : onRouter}`,
    };
  const typed = view.staged.get(key);
  if (typed === undefined) return { value: onRouter, readOnly: !column.editable };
  const failed = view.sendFailure?.keys.has(key) === true;
  return {
    value: typed,
    readOnly: !column.editable,
    notSent: true,
    phase: "staged",
    ...(failed ? { invalid: view.sendFailure!.reason } : {}),
    tip: `On the router: ${onRouter === "" ? "empty" : onRouter}`,
  };
}

function RouterNamesPane({
  columns,
  kind,
  onFailure,
  onRefusal,
  onStage,
  searchField: SearchField,
  view,
}: {
  readonly kind: NameKind;
  readonly view: NamesView;
  readonly columns: readonly NameColumn[];
  readonly onStage: (edits: readonly NameEdit[]) => void;
  readonly onFailure: ((message: string) => void) | undefined;
  readonly onRefusal: (reason: string | null) => void;
  readonly searchField: Parameters<typeof NamesWorkspace>[0]["searchField"];
}): React.JSX.Element {
  const title = kind === "source" ? "Sources" : "Destinations";
  const entries = kind === "source" ? view.sources : view.destinations;
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  // A row being renamed stays in view while its new name stops matching the search.
  const rows = useMemo(
    () =>
      entries
        .filter(
          (entry) =>
            query.length === 0 ||
            String(entry.address).includes(query) ||
            entry.name.toLowerCase().includes(query) ||
            columns.some(
              (column) =>
                // What is typed, and what the router has under it.
                routerCell(view, kind, entry, column).value.toLowerCase().includes(query) ||
                (column.id !== "joined" &&
                  fieldValue(entry, column.id as NameField).toLowerCase().includes(query)),
            ),
        )
        .map(
          (entry): SheetRow => ({
            id: String(entry.address),
            number: entry.address,
            cells: Object.fromEntries(
              columns.map((column) => [column.id, routerCell(view, kind, entry, column)]),
            ),
          }),
        ),
    [columns, entries, kind, query, view],
  );
  const short = kind === "source" ? "SRC" : "DST";
  const typed = search.trim();
  return (
    <NamesPaneFrame
      paneKind={kind}
      paneClass={`router-${kind}-pane`}
      title={title}
      count={entries.length}
      label={`${title} names`}
      // A search that matches nothing says so and offers Clear search, as Destinations and the
      // salvo list do; before, the sheet stood empty under its headings (review of round 9b).
      status={
        rows.length === 0 && typed !== "" ? (
          <NamesNoMatch
            label={title.toLowerCase()}
            search={typed}
            clearKey={`clear-${kind}-names-search`}
            onClear={() => {
              setSearch("");
            }}
          />
        ) : null
      }
      toolbar={(zoom) => (
        <>
          <SearchField
            id={`names-${kind}`}
            label={`Search ${title.toLowerCase()}`}
            placeholder={`Search ${short} name or number`}
            value={search}
            onChange={setSearch}
          />
          {zoom}
        </>
      )}
      sheet={(zoomSlot) => (
        <NamesSheet
          name={kind === "source" ? "names-sources" : "names-destinations"}
          title={`${title} names`}
          columns={columns}
          rows={rows}
          search={query}
          busy={view.sending}
          onEdit={(edits) =>
            onStage(
              edits.map(({ rowId, columnId, value }) => ({
                kind,
                address: Number(rowId),
                field: columnId as NameField,
                value,
              })),
            )
          }
          onError={(message) => onFailure?.(message)}
          onRefusal={onRefusal}
          zoomSlot={zoomSlot}
        />
      )}
    />
  );
}

/** Hubble's names for the router's levels. The router keeps its numbers. */
function LevelsPane({
  levels,
  onFailure,
  onRefusal,
  readOnlySample = false,
  store,
}: {
  readonly levels: LevelNamesView;
  readonly onFailure: ((message: string) => void) | undefined;
  readonly onRefusal: (reason: string | null) => void;
  readonly readOnlySample?: boolean;
  readonly store: LevelNamesStore;
}): React.JSX.Element {
  const refusedCount = levels.refused.size;
  const levelColumns = useMemo(
    () =>
      readOnlySample
        ? LEVEL_COLUMNS.map((column) => ({ ...column, editable: false }))
        : LEVEL_COLUMNS,
    [readOnlySample],
  );
  const rows = useMemo(
    () =>
      Array.from({ length: levels.count }, (_, index): SheetRow => {
        const level = index + 1;
        const entry = levels.names.get(level);
        const cell = (form: LevelNameForm): CellView => {
          const value = entry?.[form] ?? "";
          // Too long, or more than one line: what was typed stays, red, with why. Not saved.
          const refused = levels.refused.get(levelKey(level, form));
          if (refused !== undefined)
            return {
              value: refused.value,
              readOnly: readOnlySample,
              invalid: refused.reason,
              phase: "refused",
              tip: `${refused.reason}. Saved: ${value === "" ? "no name" : value}`,
            };
          return {
            value,
            readOnly: readOnlySample,
            ...(value === ""
              ? { tip: `Reads ${levelLabel(entry, level, form)} until it is named` }
              : readOnlySample
                ? { tip: "Sample data shown during Setup tour" }
                : {}),
          };
        };
        return {
          id: String(level),
          number: level,
          cells: { name: cell("name"), short: cell("short") },
        };
      }),
    [levels, readOnlySample],
  );
  return (
    <NamesPaneFrame
      paneKind="levels"
      paneClass="router-levels-pane"
      title="Levels"
      count={levels.count}
      label="Level names"
      toolbar={(zoom) => zoom}
      footer={
        <footer data-hubble-strip="footer">
          <span
            data-hubble-strip-text
            data-tone={refusedCount > 0 ? "attention" : undefined}
            role={refusedCount > 0 ? "status" : undefined}
          >
            {readOnlySample
              ? "Sample data · saved in this workspace"
              : refusedCount > 0
                ? `${String(refusedCount)} ${refusedCount === 1 ? "name" : "names"} can't be saved · the rest are saved in this workspace`
                : "Saved in this workspace"}
          </span>
        </footer>
      }
      sheet={(zoomSlot) => (
        <NamesSheet
          name="names-levels"
          title="Level names"
          columns={levelColumns}
          rows={rows}
          search=""
          busy={false}
          onEdit={(edits) => {
            if (readOnlySample) return;
            onRefusal(null);
            store.edit(
              edits.map(({ rowId, columnId, value }) => ({
                level: Number(rowId),
                field: columnId as LevelNameForm,
                value,
              })),
            );
          }}
          onError={(message) => onFailure?.(message)}
          onRefusal={onRefusal}
          zoomSlot={zoomSlot}
        />
      )}
    />
  );
}

/**
 * A names search that matches nothing: the lists' words, and Clear search. Hubble draws it, over
 * the pane's sheet (router.css places a region's empty state over its box).
 */
export function NamesNoMatch({
  clearKey,
  label,
  onClear,
  search,
}: {
  readonly label: string;
  readonly search: string;
  readonly clearKey: string;
  readonly onClear: () => void;
}): React.JSX.Element {
  return (
    <div data-hubble-state="empty" role="status">
      <h3 data-hubble-state-title>{`No ${label} match '${search}'`}</h3>
      <div data-hubble-state-actions>
        <button type="button" data-hubble-link data-hubble-key={clearKey} onClick={onClear}>
          Clear search
        </button>
      </div>
    </div>
  );
}

/** A pane: its toolbar with a title and count, a sheet, and Hubble's zoom at the toolbar's end. */
function NamesPaneFrame({
  count,
  footer,
  label,
  paneClass,
  paneKind,
  sheet,
  status,
  title,
  toolbar,
}: {
  readonly paneClass: string;
  readonly paneKind?: "source" | "destination" | "levels";
  readonly title: string;
  readonly count: number;
  readonly label: string;
  readonly toolbar: (zoom: React.JSX.Element) => React.ReactNode;
  readonly sheet: (zoomSlot: RefObject<HTMLElement | null>) => React.JSX.Element;
  /** What the region says over its sheet, such as a search that matches nothing. */
  readonly status?: React.JSX.Element | null;
  readonly footer?: React.JSX.Element;
}): React.JSX.Element {
  // Hubble draws this sheet's zoom control here, at the end of its toolbar.
  const zoomSlot = useRef<HTMLSpanElement | null>(null);
  return (
    <section
      className={`router-pane router-sheet-pane router-names-pane ${paneClass}`}
      data-names-pane={paneKind}
      aria-label={label}
    >
      <div data-hubble-strip="toolbar" role="toolbar" aria-label={`${label} tools`}>
        <div data-hubble-group>
          <span data-hubble-swatch />
          <h2 data-hubble-strip-title>{title}</h2>
          <span data-hubble-label>{count.toLocaleString("en-US")}</span>
        </div>
        <span data-hubble-spacer />
        {toolbar(<span ref={zoomSlot} />)}
      </div>
      <div className="router-list-frame" data-hubble-region>
        {sheet(zoomSlot)}
        {status ?? null}
      </div>
      {footer ?? null}
    </section>
  );
}

/**
 * Hubble supplies selection, typing, paste, fill and Delete; this package owns the cells and
 * what an edit means.
 */
function NamesSheet({
  busy,
  columns,
  name,
  onEdit,
  onError,
  onRefusal,
  rows,
  search,
  title,
  zoomSlot,
}: {
  /** The sheet's name for Hubble's kept zoom. */
  readonly name: RouterSheetName;
  readonly title: string;
  readonly columns: readonly NameColumn[];
  readonly rows: readonly SheetRow[];
  readonly search: string;
  readonly busy: boolean;
  readonly onEdit: (
    edits: readonly { rowId: string; columnId: string; value: string }[],
  ) => void;
  /** A piece of Hubble's kit could not start: a failure. */
  readonly onError: (message: string) => void;
  /** Hubble's sheet did not take a gesture: for the last line, never a toast. */
  readonly onRefusal: (reason: string) => void;
  /** The empty element in the pane's toolbar where Hubble draws the sheet's zoom control. */
  readonly zoomSlot: RefObject<HTMLElement | null>;
}): React.JSX.Element {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLTableElement | null>(null);
  // Hubble draws a sheet row; the spacers and the window of drawn rows follow its height.
  const rowHeight = useSheetRowHeight(gridRef, 'tbody > tr[role="row"]');
  const controlsRef = useRef<SpreadsheetControls | null>(null);
  const [firstVisible, setFirstVisible] = useState(0);
  const [viewportRows, setViewportRows] = useState(40);
  // Hubble's pan and zoom, one for each sheet: the rows in view are worked out at the zoom the
  // grid is laid out at.
  const laid = useSheetViewport({
    root: gridRef,
    viewport: viewportRef,
    slot: zoomSlot,
    name,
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
  const byId = useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows]);
  const rowIds = useMemo(() => rows.map((row) => row.id), [rows]);
  const sheetColumns = useMemo(
    (): readonly SpreadsheetColumn[] =>
      columns.map(({ id, label }) => ({ id, label })),
    [columns],
  );
  const latest = useRef({ rowIds, byId, columns, sheetColumns, busy, onEdit, onError, onRefusal, title });
  useLayoutEffect(() => {
    latest.current = { rowIds, byId, columns, sheetColumns, busy, onEdit, onError, onRefusal, title };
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
      // Hubble draws a name that has not been sent, in words and not colour alone, and brings
      // the editor: typing replaces a cell's value, Enter, F2 or a double press edits it.
      cellStates: true,
      cellEditor: true,
      getRows: () => latest.current.rowIds,
      getColumns: () => latest.current.sheetColumns,
      getCell: ({ rowId, columnId }): SpreadsheetCell | null => {
        const now = latest.current;
        const cell = now.byId.get(rowId)?.cells[columnId];
        if (cell === undefined) return null;
        return {
          value: cell.value,
          readOnly: cell.readOnly || now.busy,
          // Typed here and not yet sent to the router by Rename on router.
          ...(cell.notSent === true ? { notSent: true } : {}),
          // Refused, by this page or the router: the typed value stays, with the reason.
          ...(cell.invalid === undefined ? {} : { invalid: cell.invalid }),
        };
      },
      onEdit: (batch) => {
        const now = latest.current;
        const editable = new Set(
          now.columns.filter((column) => column.editable).map((column) => column.id),
        );
        const edits = batch.edits.filter(
          ({ rowId, columnId }) => now.byId.has(rowId) && editable.has(columnId),
        );
        if (edits.length > 0 && !now.busy) now.onEdit(edits);
      },
      onError: (error) => {
        latest.current.onRefusal(`${latest.current.title}: ${error.message}`);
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
            `Names sheet unavailable: ${error instanceof Error ? error.message : String(error)}`,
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
  const end = Math.min(rows.length, firstVisible + viewportRows + OVERSCAN_ROWS);

  // Rows that scroll into view, and cells whose state changed, need Hubble to paint them again.
  useLayoutEffect(() => {
    controlsRef.current?.refresh();
  }, [start, end, rows, columns, busy]);

  const visible = rows.slice(start, end);
  const span = columns.length + 1;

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
        className="router-names-sheet"
        data-hubble-sheet
        role="grid"
        aria-label={title}
        aria-rowcount={rows.length + 1}
        aria-colcount={span}
        data-editable={columns.some((column) => column.editable) || busy}
        aria-busy={busy}
      >
        <colgroup>
          <col className="router-sheet-gutter-column" />
          {columns.map((column, index) => (
            <col
              key={column.id}
              className={
                column.narrow === true
                  ? "router-names-short-column"
                  : index === 0 && columns.length === 2 && columns[1]?.narrow !== true
                    ? "router-names-name-column"
                    : undefined
              }
            />
          ))}
        </colgroup>
        <thead>
          <tr role="row" aria-rowindex={1}>
            <th role="columnheader" data-hubble-corner data-hubble-pinned aria-label="Number" />
            {columns.map((column, index) => (
              <th
                key={column.id}
                role="columnheader"
                data-hubble-column-heading={index === columns.length - 1 ? "end" : "start"}
                data-hubble-column={column.id}
                data-hubble-pinned
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {start > 0 ? <Spacer height={start * rowHeight} span={span} /> : null}
          {visible.map((row, offset) => (
            <tr key={row.id} role="row" aria-rowindex={start + offset + 2}>
              <th role="rowheader" scope="row" data-hubble-row-number>
                {row.number}
              </th>
              {columns.map((column) => (
                <NameCell key={column.id} row={row.id} column={column} cell={row.cells[column.id]} />
              ))}
            </tr>
          ))}
          {end < rows.length ? (
            <Spacer height={(rows.length - end) * rowHeight} span={span} />
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

function Spacer({
  height,
  span,
}: {
  readonly height: number;
  readonly span: number;
}): React.JSX.Element {
  return (
    <tr aria-hidden="true" className="router-sheet-spacer" style={{ height }}>
      <td colSpan={span} />
    </tr>
  );
}

/** One name. Hubble draws the cell, its Not sent tag and its editor. */
function NameCell({
  cell,
  column,
  row,
}: {
  readonly row: string;
  readonly column: NameColumn;
  readonly cell: CellView | undefined;
}): React.JSX.Element {
  const value = cell?.value ?? "";
  return (
    <td
      role="gridcell"
      aria-readonly={cell?.readOnly ?? true}
      data-hubble-row={row}
      data-hubble-column={column.id}
      data-name-phase={cell?.phase}
      data-hubble-tip={cell?.tip}
    >
      {value === "" ? <span data-hubble-cell-empty /> : value}
    </td>
  );
}
