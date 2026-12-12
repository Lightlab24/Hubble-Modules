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
import { pinnedStrip } from "./pinned-strip.js";

import type { RouterNameEntry } from "../router-names.js";
import {
  stagedKey,
  useNames,
  type NameEdit,
  type NameField,
  type NameKind,
  type NamesModel,
} from "./names-client.js";

const OVERSCAN_ROWS = 8;
const COLUMNS: readonly SpreadsheetColumn[] = [
  { id: "name", label: "Name" },
  { id: "description", label: "Description" },
];

/**
 * The router's own source and destination names, side by side. Typing holds a change; nothing
 * reaches the router until Rename, because a new name shows on every panel at once.
 */
export function NamesWorkspace({
  names,
  onFailure,
  searchField,
}: {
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
}): React.JSX.Element {
  const view = useNames(names);
  useEffect(() => {
    void names.load();
  }, [names]);

  if (!view.loaded)
    return view.failure === null ? (
      <div
        className="router-page-state"
        data-hubble-state="loading"
        role="status"
      >
        <span data-hubble-spinner />
        Reading the router's names
      </div>
    ) : (
      <div className="router-page-state">
        <div data-hubble-state="failed" role="alert">
          <div data-hubble-notice data-tone="failure">
            <strong data-hubble-notice-title>
              The router's names couldn't be read
            </strong>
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

  const editable = view.blocked === null && !view.sending;
  const count = view.changedCount;
  return (
    <div className="router-workspace router-names-workspace">
      <NamesPane
        kind="source"
        title="Sources"
        entries={view.sources}
        staged={view.staged}
        editable={editable}
        busy={view.sending}
        onStage={(edits) => names.stage(edits)}
        onFailure={onFailure}
        searchField={searchField}
      />
      <NamesPane
        kind="destination"
        title="Destinations"
        entries={view.destinations}
        staged={view.staged}
        editable={editable}
        busy={view.sending}
        onStage={(edits) => names.stage(edits)}
        onFailure={onFailure}
        searchField={searchField}
      />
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
          data-hubble-tip={count === 0 ? "No names changed" : undefined}
          disabled={count === 0 || view.sending}
          onClick={() => names.clear()}
        >
          Clear changes
        </button>
        <span data-hubble-spacer />
        <span
          data-hubble-strip-text
          className="router-take-summary"
          data-tone={
            view.blocked !== null && count > 0 ? "attention" : undefined
          }
        >
          {count === 0
            ? "No names changed"
            : `${String(count)} ${count === 1 ? "name" : "names"} not sent`}
          {view.blocked === null ? "" : ` · ${view.blocked}`}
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
              : `Rename ${String(count)} on router`
          }
          data-hubble-tip={
            view.sending
              ? undefined
              : (view.blocked ?? (count === 0 ? "No names changed" : undefined))
          }
          disabled={!view.sending && (count === 0 || view.blocked !== null)}
          onClick={() => {
            if (!view.sending) void names.send();
          }}
        >
          Rename on router
        </button>
      </footer>
    </div>
  );
}

function matches(
  entry: RouterNameEntry,
  staged: ReadonlyMap<string, string>,
  kind: NameKind,
  query: string,
): boolean {
  if (String(entry.address).includes(query)) return true;
  for (const field of ["name", "description"] as const) {
    if (entry[field].toLowerCase().includes(query)) return true;
    const typed = staged.get(stagedKey(kind, entry.address, field));
    if (typed?.toLowerCase().includes(query)) return true;
  }
  return false;
}

function NamesPane({
  busy,
  editable,
  entries,
  kind,
  onFailure,
  onStage,
  searchField: SearchField,
  staged,
  title,
}: {
  readonly kind: NameKind;
  readonly title: string;
  readonly entries: readonly RouterNameEntry[];
  readonly staged: ReadonlyMap<string, string>;
  readonly editable: boolean;
  /** Names are on their way to the router: no edits, but the grid keeps its look. */
  readonly busy: boolean;
  readonly onStage: (edits: readonly NameEdit[]) => void;
  readonly onFailure: ((message: string) => void) | undefined;
  readonly searchField: Parameters<typeof NamesWorkspace>[0]["searchField"];
}): React.JSX.Element {
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  // A row being renamed stays in view while its new name stops matching the search.
  const rows = useMemo(
    () =>
      query.length === 0
        ? entries
        : entries.filter((entry) => matches(entry, staged, kind, query)),
    [entries, kind, query, staged],
  );
  const short = kind === "source" ? "SRC" : "DST";
  // Hubble draws this sheet's zoom control here, at the end of its toolbar.
  const zoomSlot = useRef<HTMLSpanElement | null>(null);
  return (
    <section
      className={`router-pane router-sheet-pane router-names-pane router-${kind}-pane`}
      aria-label={`${title} names`}
    >
      <div
        data-hubble-strip="toolbar"
        role="toolbar"
        aria-label={`${title} names tools`}
      >
        <div data-hubble-group>
          <span data-hubble-swatch />
          <h2 data-hubble-strip-title>{title}</h2>
          <span data-hubble-label>
            {entries.length.toLocaleString("en-US")}
          </span>
        </div>
        <span data-hubble-spacer />
        <SearchField
          id={`names-${kind}`}
          label={`Search ${title.toLowerCase()}`}
          placeholder={`Search ${short} name or number`}
          value={search}
          onChange={setSearch}
        />
        <span ref={zoomSlot} />
      </div>
      <div className="router-list-frame" data-hubble-region>
        <NamesSheet
          kind={kind}
          title={title}
          rows={rows}
          search={query}
          staged={staged}
          editable={editable}
          busy={busy}
          onStage={onStage}
          onError={(message) => onFailure?.(message)}
          zoomSlot={zoomSlot}
        />
      </div>
    </section>
  );
}

/**
 * Hubble supplies selection, typing, paste, fill and Delete; this package owns the cells and
 * what an edit means.
 */
function NamesSheet({
  busy,
  editable,
  kind,
  onError,
  onStage,
  rows,
  search,
  staged,
  title,
  zoomSlot,
}: {
  readonly kind: NameKind;
  readonly title: string;
  readonly rows: readonly RouterNameEntry[];
  readonly search: string;
  readonly staged: ReadonlyMap<string, string>;
  readonly editable: boolean;
  readonly busy: boolean;
  readonly onStage: (edits: readonly NameEdit[]) => void;
  readonly onError: (message: string) => void;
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
  // Hubble's pan and zoom, one for each list: the rows in view are worked out at the zoom the
  // grid is laid out at.
  const laid = useSheetViewport({
    root: gridRef,
    viewport: viewportRef,
    slot: zoomSlot,
    name: kind === "source" ? "names-sources" : "names-destinations",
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
  const byAddress = useMemo(
    () => new Map(rows.map((entry) => [entry.address, entry])),
    [rows],
  );
  const latest = useRef({
    rowIds,
    byAddress,
    staged,
    editable,
    kind,
    onStage,
    onError,
  });
  useLayoutEffect(() => {
    latest.current = {
      rowIds,
      byAddress,
      staged,
      editable,
      kind,
      onStage,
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
      // Hubble draws a name that has not been sent, in words and not colour alone, and brings
      // the editor: typing replaces a cell's value, Enter, F2 or a double press edits it.
      cellStates: true,
      cellEditor: true,
      getRows: () => latest.current.rowIds,
      getColumns: () => COLUMNS,
      getCell: ({ rowId, columnId }): SpreadsheetCell | null => {
        const now = latest.current;
        const address = Number(rowId);
        const entry = now.byAddress.get(address);
        if (
          entry === undefined ||
          (columnId !== "name" && columnId !== "description")
        )
          return null;
        return {
          value:
            now.staged.get(stagedKey(now.kind, address, columnId)) ??
            entry[columnId],
          readOnly: !now.editable,
          // Typed here and not yet sent to the router by Rename.
          ...(now.staged.has(stagedKey(now.kind, address, columnId))
            ? { notSent: true }
            : {}),
        };
      },
      onEdit: (batch) => {
        const now = latest.current;
        const edits: NameEdit[] = [];
        for (const { rowId, columnId, value } of batch.edits) {
          const address = Number(rowId);
          if (
            !now.byAddress.has(address) ||
            (columnId !== "name" && columnId !== "description")
          )
            continue;
          edits.push({
            kind: now.kind,
            address,
            field: columnId as NameField,
            value,
          });
        }
        if (edits.length > 0) now.onStage(edits);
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
  const end = Math.min(
    rows.length,
    firstVisible + viewportRows + OVERSCAN_ROWS,
  );

  // Rows that scroll into view need the selection painted onto their new cells.
  useLayoutEffect(() => {
    controlsRef.current?.refresh();
  }, [start, end, rowIds, editable, staged]);

  const visible = useMemo(() => rows.slice(start, end), [end, rows, start]);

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
        className="router-names-sheet"
        data-hubble-sheet
        role="grid"
        aria-label={`${title} names`}
        aria-rowcount={rows.length + 1}
        aria-colcount={3}
        data-editable={editable || busy}
        aria-busy={busy}
      >
        <colgroup>
          <col className="router-sheet-gutter-column" />
          <col className="router-names-name-column" />
          <col />
        </colgroup>
        <thead>
          <tr role="row" aria-rowindex={1}>
            <th
              role="columnheader"
              data-hubble-corner
              data-hubble-pinned
              aria-label="Number"
            />
            <th
              role="columnheader"
              data-hubble-column-heading="start"
              data-hubble-column="name"
              data-hubble-pinned
            >
              Name
            </th>
            <th
              role="columnheader"
              data-hubble-column-heading="end"
              data-hubble-column="description"
              data-hubble-pinned
            >
              Description
            </th>
          </tr>
        </thead>
        <tbody>
          {start > 0 ? <Spacer height={start * rowHeight} /> : null}
          {visible.map((entry, offset) => (
            <NamesRow
              key={entry.address}
              entry={entry}
              rowIndex={start + offset + 2}
              editable={editable}
              typedName={staged.get(stagedKey(kind, entry.address, "name"))}
              typedDescription={staged.get(
                stagedKey(kind, entry.address, "description"),
              )}
            />
          ))}
          {end < rows.length ? (
            <Spacer height={(rows.length - end) * rowHeight} />
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

function Spacer({ height }: { readonly height: number }): React.JSX.Element {
  return (
    <tr aria-hidden="true" className="router-sheet-spacer" style={{ height }}>
      <td colSpan={3} />
    </tr>
  );
}

const NamesRow = memo(function NamesRow({
  editable,
  entry,
  rowIndex,
  typedDescription,
  typedName,
}: {
  readonly entry: RouterNameEntry;
  readonly rowIndex: number;
  readonly editable: boolean;
  readonly typedName: string | undefined;
  readonly typedDescription: string | undefined;
}): React.JSX.Element {
  const row = String(entry.address);
  const cell = (column: NameField, typed: string | undefined) => (
    <NameCell
      row={row}
      column={column}
      editable={editable}
      value={entry[column]}
      typed={typed}
    />
  );
  return (
    <tr role="row" aria-rowindex={rowIndex}>
      <th role="rowheader" scope="row" data-hubble-row-number>
        {entry.address}
      </th>
      {cell("name", typedName)}
      {cell("description", typedDescription)}
    </tr>
  );
});

/** One name. Hubble draws the cell, its Not sent tag and its editor. */
function NameCell({
  column,
  editable,
  row,
  typed,
  value,
}: {
  readonly row: string;
  readonly column: NameField;
  readonly editable: boolean;
  readonly value: string;
  readonly typed: string | undefined;
}): React.JSX.Element {
  const shown = typed ?? value;
  return (
    <td
      role="gridcell"
      aria-readonly={!editable}
      data-hubble-row={row}
      data-hubble-column={column}
      data-name-phase={typed === undefined ? undefined : "staged"}
      data-hubble-tip={
        typed === undefined
          ? undefined
          : `On the router: ${value === "" ? "empty" : value}`
      }
    >
      {shown === "" ? <span data-hubble-cell-empty /> : shown}
    </td>
  );
}
