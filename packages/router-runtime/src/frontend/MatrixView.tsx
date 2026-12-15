/**
 * Routes as Matrix: destinations down, sources across, one crosspoint where they meet.
 *
 * The view draws what it is given and reports what the operator does; it holds no route state
 * and calls no router. The Routes tab hands it live routes and the Salvos tab a salvo, through
 * the same props. Searches, Fed only and the crosspoint under the pointer are its own.
 *
 * Props, for the page that mounts it:
 *
 * - `subject`: "routes" (default) draws live routes; "salvo" draws a salvo's routes in `routes`
 *   and what is on air now in `onAir`, so a ring is what Recall will replace.
 * - `destinations`, `sources`: the rows and columns, in order, as `{ address, label }`. Give every
 *   loaded one; the view draws only what is in sight, in both directions.
 * - `levels`: the router's levels as `{ level, name }`, in order. One level: no Levels panel, no
 *   Levels button, and a press routes that level.
 * - `routes`: the source per destination and level (`routes.get(d)?.get(level)`). For live
 *   routes `{ get: (d) => state.destinations.get(d)?.routes }` fits. Give a new object when any
 *   route changes: that is what redraws the marks.
 * - `onAir`: the salvo subject only, the live routes in the same shape.
 * - `staged`: routes held for Take or on their way, by `routeCellKey(destination, level)`, as
 *   `draftRouteOverlays(state.drafts)` returns them.
 * - `failed`: routes the router refused, by the same key, with the reason.
 * - `tickedLevels`: the levels a press changes. `onTickedLevelsChange` reports a new choice.
 * - `armedSource`: the source last pressed (its column is lit, and Fed only follows it), or null.
 * - `editable`: false while a Take runs or route truth can't be trusted; `lockedReason` says why
 *   to the pointer. `stale` (a reason) dims every mark while the router reconnects.
 * - `automaticTake`: with it on, a press routes at once; the readout says so.
 * - `levelsPanelOpen` and `onLevelsPanelOpenChange`: the Levels panel's fold, kept by the page.
 * - `onPress`: a crosspoint was pressed (pointer, or Enter or Space on the active one). `press`
 *   says what it asks for and carries the changes for `changeStagedRoutes`, one per destination;
 *   with Automatic Take the page takes them at once. The page also arms `press.source`. With
 *   `rangePress` (on for routes), Enter or Space on a selection in one source column, or a
 *   Shift-press from the pointer (Hubble passes `{ range: true }` with the range it selected),
 *   presses that source for every selected destination (`matrixRangePress`); without it a
 *   Shift-press only selects. A press on a row staged from another source replaces that route
 *   without asking. A drag across crosspoints presses each one it crosses, on both subjects
 *   (`matrixDragPress`): it routes or stages as a press does and takes nothing back. Shift and a
 *   drag selects a range.
 * - `onError`: a kit piece could not load; show it as the page shows failures.
 * - `onRefusal`: Hubble's sheet did not take a gesture. Nothing failed: the page says it on its
 *   last line, never in a toast.
 * - `sourceSearch`, `fedOnly`: the toolbar's source search and Fed only (both on for routes).
 * - `toolbarStart`, `toolbarEnd`: groups of the page's own in the toolbar, such as a salvo's
 *   All | In salvo and Delete salvo.
 * - `sheetName`: the name Hubble keeps the sheet's zoom under.
 *
 * View routes, in the Levels panel, sets which levels' routes the marks show apart from Levels to
 * change. It follows Levels to change until the operator picks another, and is the view's own.
 *
 * The failed row, the last line (Clear selection, Clear staged, the count, Automatic Take, Take)
 * and the tab rows are the page's, drawn under and over this view.
 *
 * Height: give it any height. It is never shorter than its toolbar plus one heading row and two
 * crosspoint rows: three of Hubble's 30px short rows at the sheet's zoom (90px at 100%, matrix.css
 * `--router-matrix-least`), with the toolbar above, and with the Levels panel open never shorter
 * than the panel's heading, All and two levels (139px); where the frame has less, the view keeps
 * that much and the page's scroller scrolls. The headings are the numbers alone whenever the
 * standing names would leave under two rows. Its own
 * scroll stays in the sheet's box, the Levels panel scrolls inside itself, and nothing inside the
 * view stacks over the page's pinned strips. Like the rest of the page, keep the page scroller's
 * `scroll-padding-bottom` at the pinned strips' height, so the active crosspoint stops above them.
 */
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  mountSpreadsheetControls,
  mountSpreadsheetViewport,
  type SpreadsheetCell,
  type SpreadsheetControls,
  type SpreadsheetViewportControls,
} from "@hubble/module-sdk/spreadsheet-controls";

import { MAX_ROUTER_SEARCH_LENGTH } from "../page-contract.js";
import { useSheetRowHeight } from "./drawn-row-height.js";
import { LevelsPanel } from "./LevelsPanel.js";
import {
  CrosspointHeading,
  CrosspointMark,
  FoldChevron,
  MATRIX_CROSSPOINT_WIDTH,
  MATRIX_SHEET_MARKS,
  matrixSelectionFollower,
  matrixTakesPress,
  pressedDestinations,
  type MatrixCrosspointPress,
  useDockedPanel,
} from "./matrix-kit.js";
import {
  crosspointReadout,
  endpointName,
  levelsSummary,
  matrixAddressOf,
  matrixColumnId,
  matrixColumnsMatching,
  matrixDragPress,
  matrixMark,
  matrixPress,
  matrixRangePress,
  matrixRowId,
  matrixRowsMatching,
  matrixShownLevels,
  keptMatrixWindow,
  matrixWindow,
  searchText,
  type MatrixEndpoint,
  type MatrixFailure,
  type MatrixLevel,
  type MatrixMark,
  type MatrixPress,
  type MatrixRouteTable,
  type MatrixRoutesShown,
  type MatrixSubject,
} from "./matrix-model.js";
import type { RouteCellOverlay } from "./routes-sheet-model.js";
import { SettingSwitch } from "./SettingSwitch.js";
import type { RouterMatrixSheetName } from "./sheet-viewport.js";
import "./matrix.css";

export type {
  MatrixEndpoint,
  MatrixFailure,
  MatrixLevel,
  MatrixPress,
  MatrixRouteTable,
  MatrixSubject,
} from "./matrix-model.js";

export interface MatrixViewProps {
  readonly subject?: MatrixSubject;
  readonly destinations: readonly MatrixEndpoint[];
  readonly sources: readonly MatrixEndpoint[];
  readonly levels: readonly MatrixLevel[];
  readonly routes: MatrixRouteTable;
  readonly onAir?: MatrixRouteTable;
  readonly staged: ReadonlyMap<string, RouteCellOverlay>;
  readonly failed: ReadonlyMap<string, MatrixFailure>;
  readonly tickedLevels: readonly number[];
  readonly armedSource: number | null;
  readonly editable: boolean;
  readonly lockedReason?: string;
  readonly stale?: string | null;
  readonly automaticTake?: boolean;
  readonly levelsPanelOpen: boolean;
  readonly onPress: (press: MatrixPress) => void;
  readonly onTickedLevelsChange: (levels: readonly number[]) => void;
  readonly onLevelsPanelOpenChange: (open: boolean) => void;
  readonly onError: (message: string) => void;
  readonly onRefusal?: ((reason: string) => void) | undefined;
  readonly sourceSearch?: boolean;
  readonly fedOnly?: boolean;
  readonly toolbarStart?: ReactNode;
  readonly toolbarEnd?: ReactNode;
  readonly sheetName?: RouterMatrixSheetName;
  /**
   * Enter or Space on a selection in one source column, or a Shift-press, presses it for each
   * row. Without it a Shift-press only selects.
   */
  readonly rangePress?: boolean;
}

/** Rows and columns drawn past each edge of the view, so a pan shows no gap. */
const OVERSCAN_ROWS = 6;
const OVERSCAN_COLUMNS = 8;
/** The frozen columns: the destination's number, then its name. */
const GUTTER_WIDTH = 44;
const NAME_WIDTH = 160;
/** In a window under NARROW_WIDTH, so a docked Levels panel still leaves crosspoints. */
const NARROW_NAME_WIDTH = 112;
/**
 * The standing headings' height (matrix.css). Where the sheet's box can't hold them and two
 * rows, the headings are the numbers alone, one row high, as in a 280px window.
 */
const STANDING_HEADING_HEIGHT = 104;
/** Under this width the searches are shorter, so the toolbar wraps as late as it can. */
const TIGHT_WIDTH = 900;
/** Under this width the toolbar keeps destination search, Levels and zoom. */
const NARROW_WIDTH = 480;

export function MatrixView(props: MatrixViewProps): React.JSX.Element {
  const {
    subject = "routes",
    destinations,
    sources,
    levels,
    routes,
    onAir,
    staged,
    failed,
    tickedLevels,
    armedSource,
    editable,
    lockedReason,
    stale = null,
    automaticTake = false,
    levelsPanelOpen,
    onLevelsPanelOpenChange,
    onTickedLevelsChange,
    sourceSearch: showsSourceSearch = subject === "routes",
    fedOnly: showsFedOnly = subject === "routes",
    toolbarStart,
    toolbarEnd,
    sheetName = subject === "salvo" ? "salvo-matrix" : "matrix",
    rangePress = subject === "routes",
  } = props;
  const multiLevel = levels.length > 1;
  // One level is always the level a press routes.
  const ticked = useMemo(
    () =>
      multiLevel ? tickedLevels : levels.slice(0, 1).map(({ level }) => level),
    [levels, multiLevel, tickedLevels],
  );
  // View routes: which levels' routes the marks show. It follows Levels to change by default.
  const [shown, setShown] = useState<MatrixRoutesShown>("ticked");
  const viewLevels = useMemo(
    () => (multiLevel ? matrixShownLevels(shown, ticked, levels) : ticked),
    [levels, multiLevel, shown, ticked],
  );
  const followsTicked =
    viewLevels.length === ticked.length &&
    viewLevels.every((level, index) => ticked[index] === level);
  // A route staged or failed on a ticked level shows even where the marks leave that level out.
  const markedLevels = useMemo(
    () =>
      followsTicked
        ? ticked
        : levels
            .map(({ level }) => level)
            .filter(
              (level) => ticked.includes(level) || viewLevels.includes(level),
            ),
    [followsTicked, levels, ticked, viewLevels],
  );

  const [destinationTyped, setDestinationTyped] = useState("");
  const [sourceTyped, setSourceTyped] = useState("");
  const [fedOnly, setFedOnly] = useState(false);
  const destinationSearch = searchText(destinationTyped);
  const sourceSearchValue = showsSourceSearch ? searchText(sourceTyped) : null;
  const fedBy = showsFedOnly && fedOnly ? armedSource : null;

  const rows = useMemo(
    () =>
      matrixRowsMatching(destinations, {
        search: destinationSearch,
        fedBy,
        routes,
        levels:
          viewLevels.length > 0 ? viewLevels : levels.map(({ level }) => level),
      }),
    [destinationSearch, destinations, fedBy, levels, routes, viewLevels],
  );
  const columns = useMemo(
    () => matrixColumnsMatching(sources, sourceSearchValue),
    [sourceSearchValue, sources],
  );

  // What a cell shows, read by the cells and by Hubble's controls alike.
  const markOf = useCallback(
    (destination: number, source: number): MatrixMark | null =>
      matrixMark({
        destination,
        source,
        levels: viewLevels,
        stagedLevels: markedLevels,
        routes,
        onAir: subject === "salvo" ? onAir : undefined,
        staged,
        failed,
      }),
    [failed, markedLevels, onAir, routes, staged, subject, viewLevels],
  );

  const rootRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLTableElement | null>(null);
  const headRef = useRef<HTMLTableSectionElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const zoomSlot = useRef<HTMLSpanElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const levelsButton = useRef<HTMLButtonElement | null>(null);
  const controlsRef = useRef<SpreadsheetControls | null>(null);
  const rowHeight = useSheetRowHeight(gridRef, 'tbody > tr[role="row"]');

  // The room the view has: short, the headings are numbers; narrow, the toolbar is shorter.
  // The view's width, and the height of the sheet's box (the frame gives the view any height
  // down to its least, matrix.css's --router-matrix-least).
  const [room, setRoom] = useState({ width: 1366, sheet: 800 });
  useLayoutEffect(() => {
    const root = rootRef.current;
    const frame = frameRef.current;
    if (root === null || frame === null) return;
    const measure = (): void => {
      const width = root.getBoundingClientRect().width;
      const sheet = frame.getBoundingClientRect().height;
      setRoom((current) =>
        current.width === width && current.sheet === sheet
          ? current
          : { width, sheet },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    observer.observe(frame);
    return () => {
      observer.disconnect();
    };
  }, []);
  const narrow = room.width < NARROW_WIDTH;
  const nameWidth = narrow ? NARROW_NAME_WIDTH : NAME_WIDTH;
  const tight = room.width < TIGHT_WIDTH;

  // Hubble's pan and zoom. The window of drawn cells is worked out at the zoom the grid is
  // laid out at.
  const [laid, setLaid] = useState(1);
  const [scroll, setScroll] = useState({
    top: 0,
    left: 0,
    width: 0,
    height: 0,
  });
  const readScroll = useCallback(() => {
    const viewport = viewportRef.current;
    if (viewport === null) return;
    const next = {
      top: viewport.scrollTop,
      left: viewport.scrollLeft,
      width: viewport.clientWidth,
      height: viewport.clientHeight,
    };
    setScroll((current) =>
      current.top === next.top &&
      current.left === next.left &&
      current.width === next.width &&
      current.height === next.height
        ? current
        : next,
    );
  }, []);
  const latestError = useRef(props.onError);
  latestError.current = props.onError;
  const latestRefusal = useRef(props.onRefusal);
  latestRefusal.current = props.onRefusal;
  useLayoutEffect(() => {
    const grid = gridRef.current;
    const viewport = viewportRef.current;
    const control = zoomSlot.current;
    if (grid === null || viewport === null || control === null) return;
    let cancelled = false;
    let mounted: SpreadsheetViewportControls | null = null;
    void mountSpreadsheetViewport({
      root: grid,
      viewport,
      sheet: sheetName,
      zoomControl: control,
      onZoom: (_ratio, next) => {
        if (cancelled) return;
        setLaid(next);
        readScroll();
        controlsRef.current?.refresh();
      },
    }).then(
      (controls) => {
        if (cancelled) controls.dispose();
        else {
          mounted = controls;
          setViewportMounted(true);
        }
      },
      (error: unknown) => {
        if (cancelled) return;
        // Without its zoom the sheet is still drawn.
        setViewportMounted(true);
        latestError.current(
          `Matrix zoom unavailable: ${error instanceof Error ? error.message : String(error)}`,
        );
      },
    );
    return () => {
      cancelled = true;
      mounted?.dispose();
      setViewportMounted(false);
      setLaid(1);
    };
  }, [readScroll, sheetName]);
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (viewport === null) return;
    readScroll();
    const observer = new ResizeObserver(readScroll);
    observer.observe(viewport);
    return () => {
      observer.disconnect();
    };
  }, [readScroll]);

  const rowSize = rowHeight * laid;
  // getBoundingClientRect is in drawn pixels: the heading and rows at the zoom laid out.
  const compact = room.sheet < (STANDING_HEADING_HEIGHT + 2 * rowHeight) * laid;
  const columnSize = MATRIX_CROSSPOINT_WIDTH * laid;
  // The windows drawn last, kept while they still cover the view (`keptMatrixWindow`).
  const keptWindows = useRef<{
    rows: { readonly start: number; readonly end: number } | null;
    columns: { readonly start: number; readonly end: number } | null;
  }>({ rows: null, columns: null });
  const rowWindow = keptMatrixWindow(
    keptWindows.current.rows,
    matrixWindow({
      offset: scroll.top,
      extent: scroll.height,
      size: rowSize,
      count: rows.length,
      overscan: OVERSCAN_ROWS,
    }),
    rows.length,
    OVERSCAN_ROWS,
  );
  const columnWindow = keptMatrixWindow(
    keptWindows.current.columns,
    matrixWindow({
      offset: scroll.left,
      extent: scroll.width,
      size: columnSize,
      count: columns.length,
      overscan: OVERSCAN_COLUMNS,
    }),
    columns.length,
    OVERSCAN_COLUMNS,
  );
  keptWindows.current = { rows: rowWindow, columns: columnWindow };
  // Hubble's sheet controls and its pan and zoom attach to the grid before its rows are drawn.
  // Each of them changes the page's styles as it attaches; with some 2,400 crosspoints already
  // drawn, the browser styled every one again for each change, four or five times on every
  // opening of the view (0.3 to 0.5 s at 1,345 sources by 213 destinations). Drawn after, they
  // are styled once.
  const [controlsMounted, setControlsMounted] = useState(false);
  const [viewportMounted, setViewportMounted] = useState(false);
  const shownRows = useMemo(
    () => rows.slice(rowWindow.start, rowWindow.end),
    [rowWindow.end, rowWindow.start, rows],
  );
  const shownColumns = useMemo(
    () => columns.slice(columnWindow.start, columnWindow.end),
    [columnWindow.end, columnWindow.start, columns],
  );
  const drawnRows = controlsMounted && viewportMounted ? shownRows : NO_ROWS;

  // The crosspoint under the pointer, else the one the keyboard is on: the readout's subject.
  const [pointed, setPointed] = useState<{
    destination: number;
    source: number;
  } | null>(null);
  const [active, setActive] = useState<{
    destination: number;
    source: number;
  } | null>(null);

  const latest = useRef({
    rows,
    columns,
    markOf,
    editable,
    lockedReason,
    stale,
    ticked,
    routes,
    staged,
    failed,
    onPress: props.onPress,
    rangePress,
    subject,
  });
  latest.current = {
    rows,
    columns,
    markOf,
    editable,
    lockedReason,
    stale,
    ticked,
    routes,
    staged,
    failed,
    onPress: props.onPress,
    rangePress,
    subject,
  };

  const press = useCallback(
    (destination: number, source: number, how?: MatrixCrosspointPress) => {
      const current = latest.current;
      if (!current.editable) return;
      // A drag across the sheet: each crosspoint it crosses is routed (or staged, or added to
      // the salvo) as a press would, and none is taken back.
      if (how?.drag === true) {
        const crossed = matrixDragPress({
          destination,
          source,
          levels: current.ticked,
          routes: current.routes,
          staged: current.staged,
          failed: current.failed,
        });
        current.onPress(crossed);
        return;
      }
      // Without ranges, a Shift-press only selects.
      if (!matrixTakesPress(current.rangePress, how)) return;
      // A selection in this source's column with this crosspoint in it (Enter or Space), or a
      // Shift-press (the kit's range press): one press for each selected row.
      const rows = current.rangePress
        ? pressedDestinations(controlsRef.current, destination, source, how)
        : null;
      const next =
        rows === null
          ? matrixPress({
              destination,
              source,
              levels: current.ticked,
              routes: current.routes,
              staged: current.staged,
              failed: current.failed,
            })
          : matrixRangePress({
              destinations: rows,
              pressed: destination,
              source,
              levels: current.ticked,
              routes: current.routes,
              staged: current.staged,
              failed: current.failed,
            });
      // A press on a row staged from another source replaces that route, without a question:
      // the staged mark moves where the operator pressed, and Clear staged or a second press
      // takes it back (the owner's decision, December 14, 2026).
      current.onPress(next);
    },
    [],
  );

  /** Scrolls a crosspoint the keyboard moved to into view when it is not drawn yet. */
  const reveal = useCallback(
    (destination: number, source: number) => {
      const viewport = viewportRef.current;
      if (viewport === null) return;
      const rowIndex = latest.current.rows.findIndex(
        ({ address }) => address === destination,
      );
      const columnIndex = latest.current.columns.findIndex(
        ({ address }) => address === source,
      );
      if (rowIndex < 0 || columnIndex < 0) return;
      const head = headRef.current?.getBoundingClientRect().height ?? 0;
      const frozen = (GUTTER_WIDTH + nameWidth) * laid;
      const top = rowIndex * rowSize;
      const left = columnIndex * columnSize;
      const rowsShown = viewport.clientHeight - head;
      const columnsShown = viewport.clientWidth - frozen;
      let nextTop = viewport.scrollTop;
      let nextLeft = viewport.scrollLeft;
      if (top < nextTop) nextTop = top;
      else if (top + rowSize > nextTop + rowsShown)
        nextTop = top + rowSize - rowsShown;
      if (left < nextLeft) nextLeft = left;
      else if (left + columnSize > nextLeft + columnsShown)
        nextLeft = left + columnSize - columnsShown;
      if (nextTop !== viewport.scrollTop || nextLeft !== viewport.scrollLeft)
        viewport.scrollTo({ top: nextTop, left: nextLeft });
    },
    [columnSize, laid, nameWidth, rowSize],
  );
  const revealRef = useRef(reveal);
  revealRef.current = reveal;

  // Hubble's sheet controls: selection, the arrow keys and every cell's look and state.
  useEffect(() => {
    const root = gridRef.current;
    const viewport = viewportRef.current;
    if (root === null || viewport === null) return;
    let cancelled = false;
    let mounted: SpreadsheetControls | null = null;
    void mountSpreadsheetControls({
      root,
      viewport,
      cellStates: true,
      getRows: () =>
        latest.current.rows.map(({ address }) => matrixRowId(address)),
      getColumns: () =>
        latest.current.columns.map(({ address, label }) => ({
          id: matrixColumnId(address),
          label: endpointName({ address, label }),
        })),
      getCell: ({ rowId, columnId }): SpreadsheetCell | null => {
        const address = matrixAddressOf(rowId, columnId);
        if (address === null) return null;
        const current = latest.current;
        return {
          value: "",
          readOnly: true,
          ...(current.editable
            ? {}
            : {
                disabledReason:
                  current.lockedReason ?? "Routes can't be changed now",
              }),
          ...(current.stale === null || current.stale === undefined
            ? {}
            : { stale: { reason: current.stale } }),
        };
      },
      // Scrolls to another active crosspoint, or to the range's end when the active one stays.
      onSelection: matrixSelectionFollower({
        setActive,
        setPointed,
        reveal: (destination, source) => revealRef.current(destination, source),
      }),
      // Nothing is typed into a crosspoint: a press is its only change. Hubble calls this for a
      // pointer press released on the same crosspoint, or Enter or Space on the active one, and
      // for each crosspoint a drag crosses. A Shift-press selects the
      // range from the active crosspoint to it and then comes here with { range: true }; without
      // rangePress (Salvos as Matrix) that presses nothing.
      onEdit: () => undefined,
      // A drag presses each crosspoint it crosses (`{ drag: true }`), and selects no range. A
      // Hubble from before that option selects on a drag, as it did, and presses nothing.
      crosspointDrag: "press",
      onCellAction: ({ rowId, columnId }, how) => {
        const address = matrixAddressOf(rowId, columnId);
        if (address !== null)
          press(
            address.destination,
            address.source,
            how?.drag === true
              ? { drag: true }
              : how?.range === true
                ? { range: true }
                : undefined,
          );
      },
      onError: (error) => {
        latestRefusal.current?.(`Matrix: ${error.message}`);
      },
    }).then(
      (controls) => {
        if (cancelled) {
          controls.dispose();
          return;
        }
        mounted = controls;
        controlsRef.current = controls;
        setControlsMounted(true);
      },
      (error: unknown) => {
        if (cancelled) return;
        setControlsMounted(true);
        latestError.current(
          `Matrix unavailable: ${error instanceof Error ? error.message : String(error)}`,
        );
      },
    );
    return () => {
      cancelled = true;
      setControlsMounted(false);
      mounted?.dispose();
      controlsRef.current = null;
    };
  }, [press]);

  // Cells that came into view, and every change of what they show, are read again by Hubble.
  useLayoutEffect(() => {
    controlsRef.current?.refresh();
  }, [
    shownRows,
    shownColumns,
    markOf,
    editable,
    lockedReason,
    stale,
    armedSource,
  ]);

  // The column under the pointer is tinted by the kit: only the attribute changes, on the
  // cells already drawn, never a redraw of the grid.
  const pointedSource = pointed?.source ?? null;
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (grid === null) return;
    const id = pointedSource === null ? null : matrixColumnId(pointedSource);
    for (const cell of grid.querySelectorAll<HTMLElement>(
      "[data-hubble-crosspoint]",
    )) {
      const next = cell.dataset.hubbleColumn === id ? "pointed" : "";
      if (cell.getAttribute("data-hubble-crosspoint") !== next)
        cell.setAttribute("data-hubble-crosspoint", next);
    }
  }, [pointedSource, shownRows, shownColumns, markOf]);

  // A new search starts at its first match.
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (viewport !== null) viewport.scrollTop = 0;
  }, [destinationSearch, fedBy]);
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (viewport !== null) viewport.scrollLeft = 0;
  }, [sourceSearchValue]);

  const cellAt = (
    target: EventTarget | null,
  ): { destination: number; source: number } | null => {
    if (!(target instanceof Element)) return null;
    const cell = target.closest<HTMLElement>(
      "td[data-hubble-row][data-hubble-column]",
    );
    if (cell === null) return null;
    return matrixAddressOf(
      cell.dataset.hubbleRow ?? "",
      cell.dataset.hubbleColumn ?? "",
    );
  };

  const readoutOf = pointed ?? active;
  const readoutDestination =
    readoutOf === null
      ? undefined
      : destinations.find(({ address }) => address === readoutOf.destination);
  const readoutSource =
    readoutOf === null
      ? undefined
      : sources.find(({ address }) => address === readoutOf.source);
  const readout =
    readoutOf === null ||
    readoutDestination === undefined ||
    readoutSource === undefined
      ? ""
      : crosspointReadout({
          destination: readoutDestination,
          source: readoutSource,
          mark: markOf(readoutOf.destination, readoutOf.source),
          subject,
        });

  const levelsWords = levelsSummary(ticked, levels);
  // The marks' levels in words, on the Levels button too while they differ from the ticked ones.
  const shownWords = levelsSummary(viewLevels, levels);
  const levelsPanel = useDockedPanel({
    root: bodyRef,
    opener: levelsButton,
    title: "Levels to change",
    width: narrow ? 180 : 220,
    open: levelsPanelOpen,
    onOpenChange: onLevelsPanelOpenChange,
    onError: props.onError,
    enabled: multiLevel,
    body: (
      <LevelsPanel
        levels={levels}
        ticked={ticked}
        shown={shown}
        onShownChange={setShown}
        subject={subject}
        enabled={editable || subject === "salvo"}
        onTickedChange={onTickedLevelsChange}
      />
    ),
  });
  const lastColumn = columns.at(-1)?.address;
  const searched = destinationSearch !== null || fedBy !== null;

  return (
    <div
      ref={rootRef}
      className="router-matrix"
      data-compact={compact ? "" : undefined}
      data-narrow={narrow ? "" : undefined}
      data-tight={tight ? "" : undefined}
      data-levels-open={multiLevel && levelsPanelOpen ? "" : undefined}
      style={{ "--router-matrix-zoom": String(laid) } as React.CSSProperties}
    >
      <div
        data-hubble-strip="toolbar"
        role="toolbar"
        aria-label="Matrix tools"
        className="router-matrix-toolbar"
      >
        {toolbarStart}
        <div data-hubble-group className="router-matrix-search-group">
          <MatrixSearch
            id={`${sheetName}-destinations`}
            label="Search destinations"
            value={destinationTyped}
            onChange={setDestinationTyped}
          />
        </div>
        {showsSourceSearch && !narrow ? (
          <div data-hubble-group className="router-matrix-search-group">
            <MatrixSearch
              id={`${sheetName}-sources`}
              label="Search sources"
              value={sourceTyped}
              onChange={setSourceTyped}
            />
          </div>
        ) : null}
        {showsFedOnly && !narrow ? (
          <div data-hubble-group>
            <SettingSwitch
              label="Fed only"
              tip="Show only destinations fed by the lit source"
              checked={fedOnly && armedSource !== null}
              disabled={armedSource === null}
              disabledReason="Press a crosspoint to light its source first"
              onChange={setFedOnly}
            />
          </div>
        ) : null}
        <span data-hubble-spacer />
        {narrow ? null : (
          <div data-hubble-group className="router-matrix-readout-group">
            <output
              className="router-matrix-readout"
              data-hubble-strip-text
              aria-live="polite"
            >
              {readout !== "" &&
              automaticTake &&
              editable &&
              subject === "routes"
                ? `${readout} · a press routes at once`
                : readout}
            </output>
          </div>
        )}
        {automaticTake && editable && subject === "routes" ? (
          // Beside the crosspoints, where the operator is looking as they press: a press here
          // changes a live route. The switch itself is on the page's last line.
          <div data-hubble-group>
            <span
              data-hubble-tag
              data-tone="attention"
              data-hubble-key={`${sheetName}-automatic-take`}
              data-hubble-tip="Automatic Take is on: a press routes at once. Turn it off beside Take."
            >
              Auto Take
            </span>
          </div>
        ) : null}
        {multiLevel ? (
          <div data-hubble-group>
            {/* Hubble's side panel presses this to open and fold Levels to change. */}
            <button
              ref={levelsButton}
              type="button"
              // Edged, so it reads as a button; Hubble fills it while the panel is open.
              data-hubble-button="other"
              data-hubble-key={`${sheetName}-levels`}
              className="router-matrix-levels-button"
            >
              <span>Levels:</span>
              <strong>{levelsWords}</strong>
              {followsTicked ? null : (
                <>
                  <span>· View:</span>
                  <strong>{shownWords}</strong>
                </>
              )}
              <FoldChevron open={levelsPanelOpen} />
            </button>
          </div>
        ) : null}
        <div data-hubble-group>
          <span ref={zoomSlot} className="router-matrix-zoom" />
        </div>
        {toolbarEnd}
      </div>

      <div ref={bodyRef} className="router-matrix-body">
        <div
          ref={frameRef}
          className="router-matrix-frame"
          data-hubble-region
        >
          <div
            ref={viewportRef}
            className="router-matrix-viewport"
            data-hubble-sheet-scroll
            data-hubble-region-content
            onScroll={readScroll}
            onPointerMove={(event) => {
              const next = cellAt(event.target);
              setPointed((current) =>
                current?.destination === next?.destination &&
                current?.source === next?.source
                  ? current
                  : next,
              );
            }}
            onPointerLeave={() => {
              setPointed(null);
            }}
          >
            <table
              ref={gridRef}
              className="router-matrix-sheet"
              data-hubble-sheet
              {...MATRIX_SHEET_MARKS}
              role="grid"
              aria-label={
                subject === "salvo" ? "Salvo crosspoints" : "Crosspoints"
              }
              aria-rowcount={rows.length + 1}
              aria-colcount={columns.length + 2}
              data-editable={editable}
              style={{
                width:
                  GUTTER_WIDTH +
                  nameWidth +
                  columns.length * MATRIX_CROSSPOINT_WIDTH,
              }}
            >
              <colgroup>
                <col style={{ width: GUTTER_WIDTH }} />
                <col style={{ width: nameWidth }} />
                {columnWindow.start > 0 ? (
                  <col
                    style={{
                      width: columnWindow.start * MATRIX_CROSSPOINT_WIDTH,
                    }}
                  />
                ) : null}
                {shownColumns.map(({ address }) => (
                  <col
                    key={address}
                    style={{ width: MATRIX_CROSSPOINT_WIDTH }}
                  />
                ))}
                {columnWindow.end < columns.length ? (
                  <col
                    style={{
                      width:
                        (columns.length - columnWindow.end) *
                        MATRIX_CROSSPOINT_WIDTH,
                    }}
                  />
                ) : null}
              </colgroup>
              <thead ref={headRef}>
                <tr role="row" aria-rowindex={1}>
                  <th
                    role="columnheader"
                    className="router-matrix-gutter"
                    data-hubble-corner
                    data-hubble-pinned
                    data-hubble-frozen
                    aria-label="Number"
                  />
                  <th
                    role="columnheader"
                    className="router-matrix-name router-matrix-name-heading"
                    data-hubble-column-heading="start"
                    data-hubble-pinned
                    data-hubble-frozen="edge"
                  >
                    <span data-hubble-swatch />
                    <span className="router-matrix-name-heading-words">
                      Destination
                    </span>
                  </th>
                  {columnWindow.start > 0 ? <SpacerCell heading /> : null}
                  {shownColumns.map((source, offset) => (
                    <th
                      key={source.address}
                      role="columnheader"
                      aria-colindex={columnWindow.start + offset + 3}
                      aria-label={`${String(source.address)} ${endpointName(source)}`}
                      className="router-matrix-source-heading"
                      data-hubble-column-heading={
                        source.address === lastColumn ? "end" : ""
                      }
                      data-hubble-column={matrixColumnId(source.address)}
                      data-hubble-crosspoint=""
                      data-hubble-pinned
                      data-hubble-tip={endpointName(source)}
                    >
                      {source.address === armedSource ? <ArmedTint /> : null}
                      <CrosspointHeading
                        name={endpointName(source)}
                        number={source.address}
                        compact={compact}
                      />
                    </th>
                  ))}
                  {columnWindow.end < columns.length ? (
                    <SpacerCell heading />
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {rowWindow.start > 0 ? (
                  <SpacerRow height={rowWindow.start * rowHeight} />
                ) : null}
                {drawnRows.map((destination, offset) => (
                  <MatrixRow
                    key={destination.address}
                    destination={destination}
                    rowIndex={rowWindow.start + offset + 2}
                    columns={shownColumns}
                    columnStart={columnWindow.start}
                    leading={columnWindow.start > 0}
                    trailing={columnWindow.end < columns.length}
                    armedSource={armedSource}
                    markOf={markOf}
                    markWords={followsTicked ? MARK_WORDS : SHOWN_MARK_WORDS}
                  />
                ))}
                {rowWindow.end < rows.length ? (
                  <SpacerRow
                    height={(rows.length - rowWindow.end) * rowHeight}
                  />
                ) : null}
              </tbody>
            </table>
          </div>
          {rows.length === 0 || columns.length === 0 ? (
            <MatrixEmpty
              noun={rows.length === 0 ? "destinations" : "sources"}
              search={
                rows.length === 0 ? destinationSearch : sourceSearchValue
              }
              fedOnly={rows.length === 0 && fedBy !== null}
              searched={
                rows.length === 0 ? searched : sourceSearchValue !== null
              }
              onClear={() => {
                if (rows.length === 0) {
                  setDestinationTyped("");
                  setFedOnly(false);
                } else setSourceTyped("");
              }}
            />
          ) : null}
        </div>
        {levelsPanel}
      </div>
    </div>
  );
}

interface MatrixRowProps {
  readonly destination: MatrixEndpoint;
  readonly rowIndex: number;
  readonly columns: readonly MatrixEndpoint[];
  readonly columnStart: number;
  readonly leading: boolean;
  readonly trailing: boolean;
  readonly armedSource: number | null;
  readonly markOf: (destination: number, source: number) => MatrixMark | null;
  readonly markWords: Record<MatrixMark, string>;
}

const MatrixRow = memo(function MatrixRow({
  destination,
  rowIndex,
  columns,
  columnStart,
  leading,
  trailing,
  armedSource,
  markOf,
  markWords,
}: MatrixRowProps): React.JSX.Element {
  const rowId = matrixRowId(destination.address);
  return (
    <tr role="row" aria-rowindex={rowIndex}>
      <th
        role="rowheader"
        scope="row"
        className="router-matrix-gutter"
        data-hubble-row-number
        data-hubble-frozen
      >
        {destination.address}
      </th>
      <th
        role="rowheader"
        className="router-matrix-name"
        data-hubble-row-number
        data-hubble-frozen="edge"
        data-hubble-tip={
          destination.lock === undefined
            ? (destination.label ?? undefined)
            : `${destination.label ?? ""} · ${destination.lock}`
        }
      >
        <span className="router-matrix-name-line">
          <span className="router-matrix-name-text">
            {destination.label ?? ""}
          </span>
          {destination.lock === undefined ? null : (
            <span
              data-hubble-tag
              data-tone={destination.lock === "Unlocked" ? "off" : "attention"}
            >
              {destination.lock}
            </span>
          )}
        </span>
      </th>
      {leading ? <SpacerCell /> : null}
      {columns.map((source, offset) => {
        const mark = markOf(destination.address, source.address);
        return (
          <td
            key={source.address}
            role="gridcell"
            aria-colindex={columnStart + offset + 3}
            aria-readonly="true"
            className="router-matrix-crosspoint"
            data-hubble-row={rowId}
            data-hubble-column={matrixColumnId(source.address)}
            data-hubble-crosspoint=""
            // What Hubble writes on every crosspoint at its first refresh (they are all
            // read-only). Drawn with the cell, the sheet is styled once: written after, every
            // crosspoint was styled a second time on each opening of the view.
            data-hubble-cell-read-only="true"
            data-mark={mark ?? undefined}
          >
            {source.address === armedSource ? <ArmedTint /> : null}
            {mark === null ? null : (
              <CrosspointMark mark={mark} words={markWords[mark]} />
            )}
          </td>
        );
      })}
      {trailing ? <SpacerCell /> : null}
    </tr>
  );
});

const NO_ROWS: readonly MatrixEndpoint[] = Object.freeze([]);

const MARK_WORDS: Record<MatrixMark, string> = {
  full: "On every ticked level",
  half: "On some ticked levels",
  staged: "Staged",
  sending: "Sending",
  ring: "Leaving",
  failed: "Failed",
};

/** The same, while View routes shows other levels than the ticked ones. */
const SHOWN_MARK_WORDS: Record<MatrixMark, string> = {
  ...MARK_WORDS,
  full: "On every level shown",
  half: "On some levels shown",
};

/** The lit source's column: a light wash under its heading and crosspoints. */
function ArmedTint(): React.JSX.Element {
  return (
    <span
      className="router-matrix-armed"
      data-hubble-own="A crosspoint's mark pictures the router's routes"
      aria-hidden="true"
    />
  );
}

function SpacerCell({
  heading = false,
}: {
  readonly heading?: boolean;
}): React.JSX.Element {
  return heading ? (
    <th
      aria-hidden="true"
      className="router-matrix-spacer"
      data-hubble-pinned
    />
  ) : (
    <td aria-hidden="true" className="router-matrix-spacer" />
  );
}

function SpacerRow({ height }: { readonly height: number }): React.JSX.Element {
  return (
    <tr
      aria-hidden="true"
      className="router-matrix-spacer-row"
      style={{ height }}
    >
      <td colSpan={999} />
    </tr>
  );
}

/** No rows or no columns: why, and Clear search after a search, in the lists' words. */
export function MatrixEmpty({
  noun,
  search,
  fedOnly,
  searched,
  onClear,
}: {
  readonly noun: "destinations" | "sources";
  readonly search: string | null;
  readonly fedOnly: boolean;
  readonly searched: boolean;
  readonly onClear: () => void;
}): React.JSX.Element {
  const title = !searched
    ? `No ${noun} on this router yet`
    : search !== null
      ? `No ${noun} match '${search}'${fedOnly ? " and are fed by the lit source" : ""}`
      : `No ${noun} are fed by the lit source`;
  return (
    <div data-hubble-state="empty">
      <h2 data-hubble-state-title>{title}</h2>
      {searched ? (
        <div data-hubble-state-actions>
          <button
            type="button"
            data-hubble-link
            data-hubble-key={`clear-${noun}`}
            onClick={onClear}
          >
            {fedOnly && search === null
              ? "Show every destination"
              : "Clear search"}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function MatrixSearch({
  id,
  label,
  value,
  onChange,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
}): React.JSX.Element {
  const input = useRef<HTMLInputElement | null>(null);
  // Hubble's clear button follows the field's input events: say so when code set the value.
  useEffect(() => {
    const element = input.current;
    if (element !== null && element.value !== value) {
      element.value = value;
      element.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }, [value]);
  return (
    <label data-hubble-field="search" className="router-matrix-search">
      <input
        ref={input}
        type="text"
        data-hubble-key={`search-${id}`}
        aria-label={label}
        placeholder={label}
        maxLength={MAX_ROUTER_SEARCH_LENGTH}
        defaultValue={value}
        onInput={(event) => {
          const next = event.currentTarget.value;
          if (next !== value) onChange(next);
        }}
      />
    </label>
  );
}
