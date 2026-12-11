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
} from "react";

import type { RouterNameEntry } from "../router-names.js";
import {
  stagedKey,
  useNames,
  type NameEdit,
  type NameField,
  type NameKind,
  type NamesModel,
} from "./names-client.js";

const ROW_HEIGHT = 26;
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
    return (
      <div
        className="router-empty-state"
        role={view.failure === null ? "status" : "alert"}
        data-state={view.failure === null ? "loading" : "warning"}
      >
        <h3>
          {view.failure === null
            ? "Reading the router's names"
            : "The router's names couldn't be read"}
        </h3>
        <div className="router-empty-body">
          {view.failure ?? "Loading sources and destinations from the router."}
          {view.failure === null ? null : (
            <button
              className="router-control-button"
              data-hubble-button="other"
              type="button"
              onClick={() => {
                void names.load();
              }}
            >
              Try again
            </button>
          )}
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
      <footer className="router-action-bar" aria-label="Rename controls">
        <div className="router-action-primary">
          <button
            className="router-control-button"
            data-hubble-button="quiet"
            type="button"
            title={count === 0 ? "No names changed" : undefined}
            disabled={count === 0 || view.sending}
            onClick={() => names.clear()}
          >
            Clear changes
          </button>
        </div>
        <div className="router-batch-summary" />
        <div className="router-take-summary">
          <span className="router-count-summary">
            {count === 0
              ? "No names changed"
              : `${String(count)} ${count === 1 ? "name" : "names"} changed`}
          </span>
          <span className="router-take-reason">
            {view.blocked ?? (count === 0 ? "" : "Not sent")}
          </span>
        </div>
        <div className="router-take-controls">
          <button
            className="router-take-button router-names-send"
            data-hubble-button="main"
            type="button"
            // Busy, not unavailable: the button keeps its look while the names go out.
            aria-busy={view.sending}
            title={
              view.sending
                ? undefined
                : (view.blocked ?? (count === 0 ? "No names changed" : undefined))
            }
            disabled={
              !view.sending && (count === 0 || view.blocked !== null)
            }
            onClick={() => {
              if (!view.sending) void names.send();
            }}
          >
            {view.sending
              ? "Renaming"
              : count === 0
                ? "Rename on router"
                : `Rename ${String(count)} on router`}
          </button>
        </div>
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
  return (
    <section
      className="router-pane router-sheet-pane router-names-pane"
      aria-label={`${title} names`}
    >
      <div className="router-pane-heading" data-side={kind}>
        <h3>{title}</h3>
        <span className="router-pane-count">
          {entries.length.toLocaleString("en-US")}
        </span>
      </div>
      <div className="router-pane-toolbar">
        <SearchField
          label={`Search ${title.toLowerCase()}`}
          placeholder={`Search ${short} name or number`}
          value={search}
          onChange={setSearch}
        />
      </div>
      <div className="router-list-frame">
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
}): React.JSX.Element {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLTableElement | null>(null);
  const controlsRef = useRef<SpreadsheetControls | null>(null);
  const [firstVisible, setFirstVisible] = useState(0);
  const [viewportRows, setViewportRows] = useState(40);
  /** The cell being typed into. Hubble's grid has no text editor, so this sheet brings its own. */
  const [editor, setEditor] = useState<{
    readonly row: string;
    readonly column: NameField;
    /** The key that opened it replaces the value; F2 and a double-click keep it. */
    readonly initial: string | null;
  } | null>(null);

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
    editor,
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
      editor,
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
      // Hubble draws a name that has not been sent, in words and not colour alone.
      cellStates: true,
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

  // Typing on a selected cell replaces its value; F2 or a double-click edits it. Enter alone
  // moves down, as it does on the Button Matrix.
  useEffect(() => {
    const root = gridRef.current;
    if (root === null) return;
    const open = (
      cell: Element | null | undefined,
      initial: string | null,
    ): boolean => {
      const now = latest.current;
      if (
        !(cell instanceof HTMLElement) ||
        !now.editable ||
        now.editor !== null
      )
        return false;
      const { hubbleRow: row, hubbleColumn: column } = cell.dataset;
      if (row === undefined || (column !== "name" && column !== "description"))
        return false;
      if (!now.byAddress.has(Number(row))) return false;
      setEditor({ row, column, initial });
      return true;
    };
    const key = (event: KeyboardEvent): void => {
      if (
        event.target !== root ||
        event.isComposing ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      )
        return;
      const typed =
        event.key.length === 1 && event.key !== " " ? event.key : null;
      if (typed === null && event.key !== "F2") return;
      if (
        open(
          root.querySelector('[data-hubble-spreadsheet-active="true"]'),
          typed,
        )
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    const doubleClick = (event: MouseEvent): void => {
      // The grid captures the pointer while selecting, so find the cell by its position.
      const cell = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest("td");
      if (cell && root.contains(cell)) open(cell, null);
    };
    root.addEventListener("keydown", key, { capture: true });
    root.addEventListener("dblclick", doubleClick);
    return () => {
      root.removeEventListener("keydown", key, { capture: true });
      root.removeEventListener("dblclick", doubleClick);
    };
  }, []);

  const finishEdit = (
    value: string | null,
    move: "down" | "right" | "left" | null,
  ): void => {
    const open = latest.current.editor;
    if (open === null) return;
    setEditor(null);
    const address = { rowId: open.row, columnId: open.column };
    if (value !== null)
      latest.current.onStage([
        {
          kind: latest.current.kind,
          address: Number(open.row),
          field: open.column,
          value,
        },
      ]);
    if (move === null && value !== null) return;
    // Hand the keyboard back to the grid on the cell that was edited, then step on.
    const controls = controlsRef.current;
    controls?.select(address);
    if (move === "down") controls?.move?.(0, 1);
    else if (move === "right") controls?.move?.(1, 0);
    else if (move === "left") controls?.move?.(-1, 0);
  };

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (viewport === null) return;
    const measure = (): void => {
      setViewportRows(Math.ceil(viewport.clientHeight / ROW_HEIGHT));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => {
      observer.disconnect();
    };
  }, []);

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
      onScroll={(event) => {
        setFirstVisible(Math.floor(event.currentTarget.scrollTop / ROW_HEIGHT));
      }}
    >
      <table
        ref={gridRef}
        className="router-sheet router-names-sheet"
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
            <th role="columnheader" className="router-sheet-gutter">
              #
            </th>
            <th role="columnheader">Name</th>
            <th role="columnheader">Description</th>
          </tr>
        </thead>
        <tbody>
          {start > 0 ? <Spacer height={start * ROW_HEIGHT} /> : null}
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
              editing={
                editor !== null && editor.row === String(entry.address)
                  ? editor
                  : null
              }
              onFinishEdit={finishEdit}
            />
          ))}
          {end < rows.length ? (
            <Spacer height={(rows.length - end) * ROW_HEIGHT} />
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

function Spacer({ height }: { readonly height: number }): React.JSX.Element {
  return (
    <tr aria-hidden="true" style={{ height }}>
      <td className="router-sheet-spacer" colSpan={3} />
    </tr>
  );
}

type FinishEdit = (
  value: string | null,
  move: "down" | "right" | "left" | null,
) => void;

const NamesRow = memo(
  function NamesRow({
    editable,
    editing,
    entry,
    onFinishEdit,
    rowIndex,
    typedDescription,
    typedName,
  }: {
    readonly entry: RouterNameEntry;
    readonly rowIndex: number;
    readonly editable: boolean;
    readonly typedName: string | undefined;
    readonly typedDescription: string | undefined;
    readonly editing: {
      readonly column: NameField;
      readonly initial: string | null;
    } | null;
    readonly onFinishEdit: FinishEdit;
  }): React.JSX.Element {
    const row = String(entry.address);
    const cell = (column: NameField, typed: string | undefined) => (
      <NameCell
        row={row}
        column={column}
        editable={editable}
        value={entry[column]}
        typed={typed}
        editing={editing?.column === column ? editing : null}
        onFinishEdit={onFinishEdit}
      />
    );
    return (
      <tr role="row" aria-rowindex={rowIndex}>
        <th role="rowheader" scope="row" className="router-sheet-gutter">
          {entry.address}
        </th>
        {cell("name", typedName)}
        {cell("description", typedDescription)}
      </tr>
    );
  },
  // The finish callback reads the latest state itself, so a new one is no reason to redraw.
  (previous, next) =>
    previous.entry === next.entry &&
    previous.rowIndex === next.rowIndex &&
    previous.editable === next.editable &&
    previous.typedName === next.typedName &&
    previous.typedDescription === next.typedDescription &&
    previous.editing === next.editing,
);

function NameCell({
  column,
  editable,
  editing,
  onFinishEdit,
  row,
  typed,
  value,
}: {
  readonly row: string;
  readonly column: NameField;
  readonly editable: boolean;
  readonly value: string;
  readonly typed: string | undefined;
  readonly editing: { readonly initial: string | null } | null;
  readonly onFinishEdit: FinishEdit;
}): React.JSX.Element {
  return (
    <td
      role="gridcell"
      aria-readonly={!editable}
      data-hubble-row={row}
      data-hubble-column={column}
      data-name-phase={typed === undefined ? undefined : "staged"}
      data-name-editing={editing === null ? undefined : "true"}
      title={
        editing !== null
          ? undefined
          : typed === undefined
            ? value || undefined
            : `${typed} — on the router: ${value === "" ? "empty" : value}`
      }
    >
      {editing !== null ? (
        <NameInput
          label={column === "name" ? "Name" : "Description"}
          start={editing.initial ?? typed ?? value}
          selectAll={editing.initial === null}
          onFinish={onFinishEdit}
        />
      ) : typed === undefined ? (
        value
      ) : (
        <>
          {typed}
          <span className="router-names-was">
            {value === "" ? "was empty" : `was ${value}`}
          </span>
        </>
      )}
    </td>
  );
}

/** Enter keeps the value and moves down, Tab keeps it and moves across, Escape drops it. */
function NameInput({
  label,
  onFinish,
  selectAll,
  start,
}: {
  readonly label: string;
  readonly start: string;
  readonly selectAll: boolean;
  readonly onFinish: FinishEdit;
}): React.JSX.Element {
  const ref = useRef<HTMLInputElement | null>(null);
  const done = useRef(false);
  useLayoutEffect(() => {
    const input = ref.current;
    if (input === null) return;
    input.focus({ preventScroll: true });
    if (selectAll) input.select();
    else input.setSelectionRange(input.value.length, input.value.length);
  }, [selectAll]);
  const finish: FinishEdit = (value, move) => {
    if (done.current) return;
    done.current = true;
    onFinish(value, move);
  };
  return (
    <input
      ref={ref}
      className="router-names-input"
      type="text"
      aria-label={`Edit ${label}`}
      defaultValue={start}
      maxLength={256}
      spellCheck={false}
      autoComplete="off"
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        const value = event.currentTarget.value;
        if (event.key === "Escape") finish(null, null);
        else if (event.key === "Enter") finish(value, "down");
        else if (event.key === "Tab")
          finish(value, event.shiftKey ? "left" : "right");
        else {
          // The grid must not take these keys as navigation or shortcuts.
          event.stopPropagation();
          return;
        }
        event.preventDefault();
        event.stopPropagation();
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onCopy={(event) => event.stopPropagation()}
      onCut={(event) => event.stopPropagation()}
      onPaste={(event) => event.stopPropagation()}
      onBlur={(event) => finish(event.currentTarget.value, null)}
    />
  );
}
