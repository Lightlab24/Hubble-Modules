import { Minus, Plus, Trash2 } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { showUndo } from "./failure-toast.js";
import {
  levelRangeLabel,
  nextSalvoName,
  salvoIsOnRouter,
  salvoMappings,
  salvoRouterMatch,
  salvoSummary,
  type Salvo,
  type SalvoEdit,
  type SalvoMapping,
} from "../salvos.js";
import type { RouterSourceEntry } from "../page-contract.js";
import {
  MAX_ROUTER_CACHED_PAGES_PER_RESOURCE,
  sourceAt,
  type RouterDraftMapping,
  type RouterState,
} from "./router-state.js";
import type { RouterConnection } from "./use-router-state.js";
import { VirtualRouterList } from "./VirtualRouterList.js";
import {
  DestinationRow,
  ROUTER_DESTINATION_ROW_HEIGHT,
  ROUTER_LIST_OVERSCAN,
  ROUTER_PAGE_SIZE,
  ROUTER_SEARCH_DELAY_MS,
  ROUTER_SOURCE_ROW_HEIGHT,
  RouterLevelSelector,
  RouterListStatus,
  RouterPaneHeading,
  RouterSearchField,
  RouterSegment,
  SourceRow,
  destinationDisplayName,
  destinationListModel,
  destinationPageLimit,
  normalizedSearch,
  pageListIdentity,
  pageRequestIdentity,
  routeTruthIsReady,
  sourceDisplayName,
  sourceLabelMap,
  sourceListModel,
  sourceRouteDeltaMap,
  sourceRouteDestinationMap,
  useCoalescedFirstPageReload,
  useDebouncedValue,
  useRouterPageLoader,
  type RouterPageView,
} from "./RouterView.js";
import { useSalvos, type SalvoModel } from "./salvo-client.js";
import { SalvoSheet, type SalvoSheetMode } from "./SalvoSheet.js";
import { routesSheetColumns } from "./routes-sheet-model.js";
import { uuid } from "./uuid.js";

const SALVO_SHOW_OPTIONS: readonly {
  readonly id: SalvoSheetMode;
  readonly label: string;
}[] = [
  { id: "all", label: "All" },
  { id: "salvo", label: "In salvo" },
];

interface UndoNotice {
  readonly text: string;
  readonly edits: readonly SalvoEdit[];
}

/**
 * The Salvos tab: saved salvos on the left, and the same Patch lists or
 * Spreadsheet as Routes on the right, where picks go into the selected salvo
 * instead of the router. Recall sends the whole salvo at once.
 */
export function SalvosWorkspace({
  onFailure,
  presentation,
  router,
  salvos,
  showsLevels,
  state,
}: {
  readonly onFailure: ((message: string) => void) | undefined;
  readonly presentation: RouterPageView;
  readonly router: RouterConnection;
  readonly salvos: SalvoModel;
  readonly showsLevels: boolean;
  readonly state: RouterState;
}): React.JSX.Element {
  const view = useSalvos(salvos);
  useEffect(() => {
    void salvos.load();
  }, [salvos]);
  const list = view.document.salvos;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = list.find(({ id }) => id === selectedId) ?? list[0] ?? null;
  const [renamingId, setRenamingId] = useState<string | null>(null);
  // What was just taken away is said in Hubble's toast, with Undo (and ⌘Z while it shows).
  const setUndo = (notice: UndoNotice): void => {
    showUndo(notice.text, () => {
      edit(notice.edits);
    });
  };
  // Every destination first; In salvo narrows to the salvo's own rows.
  const [show, setShow] = useState<SalvoSheetMode>("all");
  const [recalling, setRecalling] = useState(false);
  const [picks, setPicks] = useState<SalvoPicks>(NO_PICKS);
  // A different salvo starts a fresh pick.
  useEffect(() => setPicks(NO_PICKS), [selected?.id]);

  const configuredLevels = useMemo(
    () => Array.from({ length: state.levels }, (_, index) => index + 1),
    [state.levels],
  );
  const [pickLevels, setPickLevels] =
    useState<readonly number[]>(configuredLevels);
  const [levelSelectorOpen, setLevelSelectorOpen] = useState(false);
  const truthReady = routeTruthIsReady(state);

  const edit = useCallback(
    (edits: readonly SalvoEdit[]): boolean => salvos.edit(edits),
    [salvos],
  );

  // Salvos show what every destination has now, so every page loads, as on the Spreadsheet.
  const sourceModel = useMemo(() => sourceListModel(state, null), [state]);
  const destinationModel = useMemo(
    () => destinationListModel(state, null, null, []),
    [state],
  );
  const requestSource = useCallback(
    (afterAddress: number | null): Promise<void> =>
      router.loadSourcePage({
        afterAddress,
        limit: ROUTER_PAGE_SIZE,
        search: null,
      }),
    [router],
  );
  const requestDestination = useCallback(
    (afterAddress: number | null): Promise<void> =>
      router.loadDestinationPage({
        afterAddress,
        limit: destinationPageLimit(state.levels),
        search: null,
        source: null,
        levels: [],
      }),
    [router, state.levels],
  );
  const sourceRequestIdentity = pageRequestIdentity(state, "sources", {
    levels: [],
    search: null,
    source: null,
  });
  const destinationRequestIdentity = pageRequestIdentity(
    state,
    "destinations",
    { levels: [], search: null, source: null },
  );
  const sourceLoader = useRouterPageLoader(
    sourceRequestIdentity,
    requestSource,
  );
  const destinationLoader = useRouterPageLoader(
    destinationRequestIdentity,
    requestDestination,
  );
  useCoalescedFirstPageReload(
    state.pageReloads.sources,
    sourceRequestIdentity,
    sourceLoader.loadPage,
  );
  useCoalescedFirstPageReload(
    state.pageReloads.destinations,
    destinationRequestIdentity,
    destinationLoader.loadPage,
  );
  const loadMoreSources =
    !state.pageReloads.sources &&
    sourceModel.hasMore &&
    sourceLoader.phase === "idle" &&
    state.pages.sources.length < MAX_ROUTER_CACHED_PAGES_PER_RESOURCE;
  const loadMoreDestinations =
    !state.pageReloads.destinations &&
    destinationModel.hasMore &&
    destinationLoader.phase === "idle" &&
    state.pages.destinations.length < MAX_ROUTER_CACHED_PAGES_PER_RESOURCE;
  const loadSourcePage = sourceLoader.loadPage;
  const loadDestinationPage = destinationLoader.loadPage;
  useEffect(() => {
    if (loadMoreSources)
      void loadSourcePage(sourceModel.nextAfterAddress).catch(() => undefined);
  }, [loadMoreSources, loadSourcePage, sourceModel.nextAfterAddress]);
  useEffect(() => {
    if (loadMoreDestinations)
      void loadDestinationPage(destinationModel.nextAfterAddress).catch(
        () => undefined,
      );
  }, [
    destinationModel.nextAfterAddress,
    loadDestinationPage,
    loadMoreDestinations,
  ]);

  const sourceLabels = useMemo(() => sourceLabelMap(state), [state]);
  const current = useCallback(
    (destination: number, level: number) =>
      sourceAt(state, destination, level),
    [state],
  );

  const removeRowsNotice = (salvo: Salvo, count: number): void => {
    const removed = salvo.rows.slice(count);
    if (
      removed.some(
        ({ destination, routes }) => destination !== null || routes.length > 0,
      )
    )
      setUndo({
        text: `${String(removed.length)} ${removed.length === 1 ? "row" : "rows"} taken out of ${salvo.name}`,
        edits: [
          {
            type: "restore-rows",
            salvoId: salvo.id,
            rows: removed,
            index: count,
          },
        ],
      });
  };
  const setRowCount = (salvo: Salvo, count: number): void => {
    const next = Math.max(0, Math.min(256, Math.floor(count)));
    if (next === salvo.rows.length) return;
    const rowIds = Array.from(
      { length: Math.max(0, next - salvo.rows.length) },
      () => uuid(),
    );
    if (
      edit([
        { type: "set-row-count", salvoId: salvo.id, count: next, rowIds },
      ]) &&
      next < salvo.rows.length
    )
      removeRowsNotice(salvo, next);
  };

  const recall = (salvo: Salvo): void => {
    setRecalling(true);
    void salvos.recall(salvo.id).finally(() => setRecalling(false));
  };

  const match = useMemo(
    () => (selected === null ? null : salvoRouterMatch(selected, current)),
    [current, selected],
  );

  return (
    <div
      className="router-workspace router-salvo-workspace"
      data-presentation={presentation}
    >
      <SalvoListPane
        current={current}
        list={list}
        loaded={view.loaded}
        renamingId={renamingId}
        selectedId={selected?.id ?? null}
        onAdd={() => {
          const id = uuid();
          if (
            edit([{ type: "add-salvo", salvoId: id, name: nextSalvoName(list) }])
          ) {
            setSelectedId(id);
            setRenamingId(id);
            // On the Spreadsheet a new salvo starts on its own rows, ready for a count;
            // Patch keeps every destination so there is something to pick.
            if (presentation === "routes") setShow("salvo");
          }
        }}
        onDelete={(salvo) => {
          const index = list.findIndex(({ id }) => id === salvo.id);
          if (edit([{ type: "delete-salvo", salvoId: salvo.id }]))
            setUndo({
              text: `${salvo.name} deleted`,
              edits: [{ type: "restore-salvo", salvo, index }],
            });
        }}
        onRename={(salvo, name) => {
          setRenamingId(null);
          if (name.trim() !== "" && name.trim() !== salvo.name)
            edit([{ type: "rename-salvo", salvoId: salvo.id, name }]);
        }}
        onRenameStart={setRenamingId}
        onRenameCancel={() => setRenamingId(null)}
        onSelect={setSelectedId}
      />
      {presentation === "patch" ? (
        <SalvoPatch
          configuredLevels={configuredLevels}
          destinationLoader={destinationLoader}
          destinationModel={destinationModel}
          edit={edit}
          pickLevels={pickLevels}
          picks={picks}
          salvo={selected}
          show={show}
          showsLevels={showsLevels}
          sourceLabels={sourceLabels}
          sourceLoader={sourceLoader}
          sourceModel={sourceModel}
          state={state}
          onPicksChange={setPicks}
          onShowChange={setShow}
        />
      ) : (
        <section
          className="router-pane router-sheet-pane"
          aria-label={selected === null ? "Salvo" : `${selected.name} routes`}
        >
          <SalvoSheetPane
            destinations={destinationModel.items}
            edit={edit}
            onFailure={onFailure}
            onRowCount={setRowCount}
            salvo={selected}
            show={show}
            showsLevels={showsLevels}
            sourceLabels={sourceLabels}
            sources={sourceModel.items}
            state={state}
            onShowChange={setShow}
          />
        </section>
      )}
      {presentation === "patch" ? (
        <SalvoTray
          current={current}
          edit={edit}
          salvo={selected}
          sourceLabels={sourceLabels}
          state={state}
        />
      ) : null}
      <footer
        className="router-action-bar router-salvo-action-bar"
        aria-label="Salvo controls"
      >
        <div className="router-action-primary">
          {presentation === "patch" ? (
            <button
              className="router-control-button"
              data-hubble-button="quiet"
              type="button"
              title={
                picks.source === null && picks.destinations.length === 0
                  ? "Nothing is selected"
                  : undefined
              }
              disabled={
                picks.source === null && picks.destinations.length === 0
              }
              onClick={() => setPicks(NO_PICKS)}
            >
              Clear selection
            </button>
          ) : null}
          {presentation === "patch" && showsLevels ? (
            <RouterLevelSelector
              configuredLevels={configuredLevels}
              disabled={selected === null}
              label="Add"
              open={levelSelectorOpen}
              selectedLevels={pickLevels}
              onOpenChange={setLevelSelectorOpen}
              onSelectedLevelsChange={setPickLevels}
              onToggleLevel={(level, checked) =>
                setPickLevels((levels) =>
                  checked
                    ? [...new Set([...levels, level])].sort(
                        (left, right) => left - right,
                      )
                    : levels.filter((item) => item !== level),
                )
              }
            />
          ) : null}
        </div>
        <div className="router-batch-summary" />
        <div className="router-take-summary">
          <span className="router-count-summary">
            {selected === null || match === null
              ? "No salvo selected"
              : salvoMatchLabel(selected, match)}
          </span>
        </div>
        <div className="router-take-controls">
          <button
            className="router-take-button router-salvo-recall"
            data-hubble-button="main"
            type="button"
            // Busy, not unavailable: the button keeps its look while the salvo goes out.
            aria-busy={recalling}
            title={
              recalling
                ? undefined
                : selected === null
                  ? "Select a salvo first"
                  : salvoMappings(selected).length === 0
                    ? "This salvo has no routes"
                    : state.transport !== "connected" || !truthReady
                      ? "Not available until the router is connected"
                      : undefined
            }
            disabled={
              !recalling &&
              (selected === null ||
                salvoMappings(selected).length === 0 ||
                state.transport !== "connected" ||
                !truthReady)
            }
            onClick={() => {
              if (selected !== null && !recalling) recall(selected);
            }}
          >
            {recalling
              ? "Recalling"
              : selected === null
                ? "Recall"
                : `Recall ${selected.name}`}
          </button>
        </div>
      </footer>
    </div>
  );
}

function salvoMatchLabel(
  salvo: Salvo,
  match: ReturnType<typeof salvoRouterMatch>,
): string {
  if (match.total === 0) return `${salvo.name} has no routes yet`;
  const count = `${String(match.total)} ${match.total === 1 ? "destination" : "destinations"}`;
  if (salvoIsOnRouter(match)) return `${count} · on the router now`;
  const changes = match.total - match.onRouter;
  return changes === match.total
    ? `${count} · Recall changes all ${String(changes)}`
    : `${count} · Recall changes ${String(changes)}`;
}

function SalvoListPane({
  current,
  list,
  loaded,
  onAdd,
  onDelete,
  onRename,
  onRenameCancel,
  onRenameStart,
  onSelect,
  renamingId,
  selectedId,
}: {
  readonly current: (destination: number, level: number) => number | null;
  readonly list: readonly Salvo[];
  readonly loaded: boolean;
  readonly onAdd: () => void;
  readonly onDelete: (salvo: Salvo) => void;
  readonly onRename: (salvo: Salvo, name: string) => void;
  readonly onRenameCancel: () => void;
  readonly onRenameStart: (id: string) => void;
  readonly onSelect: (id: string) => void;
  readonly renamingId: string | null;
  readonly selectedId: string | null;
}): React.JSX.Element {
  const [searchInput, setSearchInput] = useState("");
  const search = normalizedSearch(searchInput);
  const shown =
    search === null
      ? list
      : list.filter(({ name }) =>
          name.normalize("NFKC").toLocaleLowerCase("en-US").includes(search),
        );
  // The list is one Tab stop. Arrows move the selection, Enter or F2 renames, Delete deletes
  // (with Undo). When a rename ends, focus goes back to its row.
  const rowRefs = useRef(new Map<string, HTMLLIElement>());
  const wasRenaming = useRef<string | null>(null);
  useEffect(() => {
    const previous = wasRenaming.current;
    wasRenaming.current = renamingId;
    if (previous !== null && renamingId === null)
      rowRefs.current.get(previous)?.focus();
  }, [renamingId]);
  const tabStop =
    shown.find(({ id }) => id === selectedId)?.id ?? shown[0]?.id ?? null;
  return (
    <section
      className="router-pane router-resource-pane router-salvo-pane"
      aria-labelledby="router-salvos-title"
    >
      <div className="router-pane-heading" data-side="salvo">
        <h3 id="router-salvos-title">Salvos</h3>
        <span className="router-pane-count">{list.length}</span>
      </div>
      <div className="router-pane-toolbar">
        <RouterSearchField
          label="Search salvos"
          placeholder="Search salvos"
          value={searchInput}
          onChange={setSearchInput}
        />
        <button
          className="router-control-button router-salvo-add"
          data-hubble-button="other"
          type="button"
          title={
            list.length >= 256 ? "256 salvos is the most there can be" : undefined
          }
          disabled={!loaded || list.length >= 256}
          onClick={onAdd}
        >
          <Plus aria-hidden="true" size={13} strokeWidth={2} />
          Add salvo
        </button>
      </div>
      <div className="router-list-frame">
        <ul className="router-salvo-list" role="listbox" aria-label="Salvos">
          {shown.map((salvo) => {
            const match = salvoRouterMatch(salvo, current);
            const live = salvoIsOnRouter(match);
            const selected = salvo.id === selectedId;
            return (
              <li
                key={salvo.id}
                role="option"
                aria-selected={selected}
                className="router-salvo-row"
                data-selected={selected ? "true" : "false"}
                tabIndex={salvo.id === tabStop ? 0 : -1}
                ref={(element) => {
                  if (element === null) rowRefs.current.delete(salvo.id);
                  else rowRefs.current.set(salvo.id, element);
                }}
                onKeyDown={(event) => {
                  // Keys typed in the name field or on the row's own button are theirs.
                  if (event.target !== event.currentTarget) return;
                  const index = shown.findIndex(({ id }) => id === salvo.id);
                  const move = (to: number): void => {
                    const next = shown[Math.max(0, Math.min(shown.length - 1, to))];
                    if (next === undefined) return;
                    event.preventDefault();
                    onSelect(next.id);
                    rowRefs.current.get(next.id)?.focus();
                  };
                  if (event.key === "ArrowDown") move(index + 1);
                  else if (event.key === "ArrowUp") move(index - 1);
                  else if (event.key === "Home") move(0);
                  else if (event.key === "End") move(shown.length - 1);
                  else if (event.key === " ") {
                    event.preventDefault();
                    onSelect(salvo.id);
                  } else if (event.key === "Enter" || event.key === "F2") {
                    event.preventDefault();
                    onSelect(salvo.id);
                    onRenameStart(salvo.id);
                  } else if (event.key === "Delete" || event.key === "Backspace") {
                    event.preventDefault();
                    const neighbour = shown[index + 1] ?? shown[index - 1];
                    onDelete(salvo);
                    if (neighbour !== undefined) {
                      onSelect(neighbour.id);
                      rowRefs.current.get(neighbour.id)?.focus();
                    }
                  }
                }}
                onClick={() => onSelect(salvo.id)}
                onDoubleClick={() => onRenameStart(salvo.id)}
              >
                <span className="router-salvo-copy">
                  {renamingId === salvo.id ? (
                    <SalvoNameInput
                      name={salvo.name}
                      onCancel={onRenameCancel}
                      onCommit={(name) => onRename(salvo, name)}
                    />
                  ) : (
                    <strong title="Double-click or press Enter to rename">
                      {salvo.name}
                    </strong>
                  )}
                  <span className="router-address">{salvoSummary(salvo)}</span>
                </span>
                <span
                  className="router-salvo-status"
                  data-live={live ? "true" : "false"}
                >
                  {live ? (
                    <>
                      <span className="router-salvo-dot" aria-hidden="true" />
                      On router
                    </>
                  ) : match.onRouter > 0 ? (
                    `${String(match.onRouter)} of ${String(match.total)} on router`
                  ) : null}
                </span>
                {selected ? (
                  <button
                    className="router-icon-button router-salvo-delete"
                    type="button"
                    aria-label={`Delete ${salvo.name}`}
                    title={`Delete ${salvo.name}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onDelete(salvo);
                    }}
                  >
                    <Trash2 aria-hidden="true" size={13} strokeWidth={1.8} />
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
        {loaded && list.length === 0 ? (
          <div className="router-list-message" role="status" data-state="empty">
            No salvos yet. Add one to start.
          </div>
        ) : null}
        {loaded && list.length > 0 && shown.length === 0 ? (
          <div className="router-list-message" role="status" data-state="empty">
            No salvos match this search.
          </div>
        ) : null}
      </div>
    </section>
  );
}

function SalvoNameInput({
  name,
  onCancel,
  onCommit,
}: {
  readonly name: string;
  readonly onCancel: () => void;
  readonly onCommit: (name: string) => void;
}): React.JSX.Element {
  const [draft, setDraft] = useState(name);
  const done = useRef(false);
  const input = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  return (
    <input
      ref={input}
      className="router-salvo-name-input"
      aria-label="Salvo name"
      maxLength={64}
      value={draft}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          done.current = true;
          onCommit(draft);
        } else if (event.key === "Escape") {
          done.current = true;
          onCancel();
        }
      }}
      onBlur={() => {
        if (!done.current) onCommit(draft);
      }}
    />
  );
}

type Loader = ReturnType<typeof useRouterPageLoader>;

interface SalvoPicks {
  readonly source: number | null;
  readonly destinations: readonly number[];
}
const NO_PICKS: SalvoPicks = { source: null, destinations: [] };

/** What a salvo routes, shown the way staged routes show on Patch. */
function salvoDrafts(
  salvo: Salvo | null,
  state: RouterState,
): readonly RouterDraftMapping[] {
  if (salvo === null) return [];
  return salvoMappings(salvo).map(
    (mapping): RouterDraftMapping => ({
      mappingId: `${salvo.id}:${String(mapping.destination)}:${String(mapping.source)}`,
      source: mapping.source,
      destination: mapping.destination,
      levels: mapping.levels,
      expected: mapping.levels.map((level) => ({
        level,
        source: sourceAt(state, mapping.destination, level),
      })),
      baselineGeneration: state.version.generation,
      operationId: null,
      observedDesiredLevels: [],
      observedContradictoryLevels: [],
      targets: [],
      dispatchDiagnostics: [],
      dispatchOutcomes: [],
      status: "staged",
    }),
  );
}

function SalvoPatch({
  configuredLevels,
  destinationLoader,
  destinationModel,
  edit,
  onPicksChange,
  onShowChange,
  pickLevels,
  picks,
  salvo,
  show,
  showsLevels,
  sourceLabels,
  sourceLoader,
  sourceModel,
  state,
}: {
  readonly configuredLevels: readonly number[];
  readonly destinationLoader: Loader;
  readonly destinationModel: ReturnType<typeof destinationListModel>;
  readonly edit: (edits: readonly SalvoEdit[]) => boolean;
  readonly onPicksChange: (picks: SalvoPicks) => void;
  readonly onShowChange: (show: SalvoSheetMode) => void;
  readonly pickLevels: readonly number[];
  readonly picks: SalvoPicks;
  readonly salvo: Salvo | null;
  readonly show: SalvoSheetMode;
  readonly showsLevels: boolean;
  readonly sourceLabels: ReadonlyMap<number, string | null>;
  readonly sourceLoader: Loader;
  readonly sourceModel: ReturnType<typeof sourceListModel>;
  readonly state: RouterState;
}): React.JSX.Element {
  const [sourceSearchInput, setSourceSearchInput] = useState("");
  const [destinationSearchInput, setDestinationSearchInput] = useState("");
  const sourceSearch = normalizedSearch(
    useDebouncedValue(sourceSearchInput, ROUTER_SEARCH_DELAY_MS),
  );
  const destinationSearch = normalizedSearch(
    useDebouncedValue(destinationSearchInput, ROUTER_SEARCH_DELAY_MS),
  );
  const pickedSource = picks.source;
  const pickedDestinations = picks.destinations;
  const anchor = useRef<number | null>(null);
  const [focusedSource, setFocusedSource] = useState<number | null>(null);
  const [focusedDestination, setFocusedDestination] = useState<number | null>(
    null,
  );
  const drafts = useMemo(() => salvoDrafts(salvo, state), [salvo, state]);
  const displayState = useMemo(
    () => ({ ...state, drafts }) as RouterState,
    [drafts, state],
  );
  const inSalvo = useMemo(
    () =>
      new Set(
        salvo?.rows.flatMap(({ destination }) =>
          destination === null ? [] : [destination],
        ) ?? [],
      ),
    [salvo],
  );
  const sourceRouteDeltas = useMemo(
    () => sourceRouteDeltaMap(displayState, configuredLevels),
    [configuredLevels, displayState],
  );
  const sourceRouteDestinations = useMemo(
    () => sourceRouteDestinationMap(state, configuredLevels),
    [configuredLevels, state],
  );
  const sourceItems = useMemo(
    () =>
      sourceSearch === null
        ? sourceModel.items
        : sourceModel.items.filter((item) =>
            matches(item.address, item.label, sourceSearch),
          ),
    [sourceModel.items, sourceSearch],
  );
  const destinationItems = useMemo(
    () =>
      destinationModel.items.filter(
        (item) =>
          (show === "all" || inSalvo.has(item.address)) &&
          (destinationSearch === null ||
            matches(item.address, item.label, destinationSearch)),
      ),
    [destinationModel.items, destinationSearch, inSalvo, show],
  );

  const assign = useCallback(
    (source: number, destinations: readonly number[]): void => {
      if (salvo === null || destinations.length === 0) return;
      if (pickLevels.length === 0) return;
      edit([
        {
          type: "set-sources",
          salvoId: salvo.id,
          changes: destinations.map((destination) => ({
            target: { destination, newRowId: uuid() },
            levels: pickLevels,
            source,
          })),
        },
      ]);
    },
    [edit, pickLevels, salvo],
  );

  /** A source pick puts that source on every picked destination, at the chosen levels. */
  const pickSource = (source: number): void => {
    onPicksChange({ source, destinations: pickedDestinations });
    assign(source, pickedDestinations);
  };
  /** Click picks one destination, ⌘-click adds or drops one, Shift-click a run. */
  const pickDestination = (
    destination: number,
    gesture: { readonly range: boolean; readonly toggle: boolean },
  ): void => {
    let next: readonly number[];
    let added: readonly number[];
    if (gesture.range && anchor.current !== null) {
      const from = destinationItems.findIndex(
        ({ address }) => address === anchor.current,
      );
      const to = destinationItems.findIndex(
        ({ address }) => address === destination,
      );
      const run =
        from < 0 || to < 0
          ? [destination]
          : destinationItems
              .slice(Math.min(from, to), Math.max(from, to) + 1)
              .map(({ address }) => address);
      added = run.filter((item) => !pickedDestinations.includes(item));
      next = [...pickedDestinations, ...added];
    } else if (gesture.toggle) {
      anchor.current = destination;
      if (pickedDestinations.includes(destination)) {
        next = pickedDestinations.filter((item) => item !== destination);
        added = [];
      } else {
        next = [...pickedDestinations, destination];
        added = [destination];
      }
    } else {
      anchor.current = destination;
      next = [destination];
      added = [destination];
    }
    onPicksChange({ source: pickedSource, destinations: next });
    if (pickedSource !== null) assign(pickedSource, added);
  };
  const clearPicks = (event: React.KeyboardEvent): void => {
    if (event.key === "Escape") onPicksChange(NO_PICKS);
  };

  return (
    <>
      <section
        className="router-pane router-resource-pane router-source-pane"
        aria-labelledby="router-salvo-sources-title"
        onKeyDown={clearPicks}
      >
        <RouterPaneHeading
          id="router-salvo-sources-title"
          label="Sources"
          loadedCount={sourceModel.items.length}
          side="source"
          totalCount={sourceModel.totalCount}
        />
        <div className="router-pane-toolbar">
          <RouterSearchField
            label="Search sources"
            placeholder="Search label or address"
            value={sourceSearchInput}
            onChange={setSourceSearchInput}
          />
        </div>
        <div className="router-list-frame">
          <VirtualRouterList
            activeAddress={
              focusedSource ?? pickedSource ?? sourceItems[0]?.address ?? null
            }
            ariaLabel="Sources"
            busy={sourceLoader.phase === "loading"}
            className="router-virtual-list"
            hasMore={false}
            items={sourceItems}
            loadPage={sourceLoader.loadPage}
            onActiveAddressChange={setFocusedSource}
            onActivateAddress={pickSource}
            onToggleAddress={pickSource}
            overscan={ROUTER_LIST_OVERSCAN}
            pageIdentity={`salvo-sources:${String(sourceSearch)}`}
            renderRow={(source: RouterSourceEntry) => (
              <SourceRow
                currentForSelectedDestination={false}
                destinations={sourceRouteDestinations.get(source.address) ?? []}
                routeDelta={sourceRouteDeltas.get(source.address)}
                selected={pickedSource === source.address}
                source={source}
                stagedLabel="In salvo"
                stagedSource={drafts.some(
                  (draft) => draft.source === source.address,
                )}
              />
            )}
            rowHeight={ROUTER_SOURCE_ROW_HEIGHT}
            selectedAddress={pickedSource}
            totalCount={sourceItems.length}
          />
          <RouterListStatus
            busy={sourceLoader.phase === "loading"}
            hasPage={sourceModel.hasPage}
            itemCount={sourceItems.length}
            label="sources"
            phase={sourceLoader.phase}
            search={sourceSearch}
            totalCount={sourceItems.length}
            onRetry={() => sourceLoader.loadPage(sourceLoader.failedAfterAddress)}
          />
        </div>
      </section>
      <section
        className="router-pane router-resource-pane router-destination-pane"
        aria-labelledby="router-salvo-destinations-title"
        onKeyDown={clearPicks}
      >
        <RouterPaneHeading
          id="router-salvo-destinations-title"
          label="Destinations"
          loadedCount={destinationModel.items.length}
          side="destination"
          totalCount={destinationModel.totalCount}
        />
        <div className="router-pane-toolbar">
          <RouterSearchField
            label="Search destinations"
            placeholder="Search label or address"
            value={destinationSearchInput}
            onChange={setDestinationSearchInput}
          />
          <RouterSegment
            label="Show destinations"
            options={SALVO_SHOW_OPTIONS}
            value={show}
            onChange={onShowChange}
          />
        </div>
        <div className="router-list-frame">
          <VirtualRouterList
            activeAddress={
              focusedDestination ??
              pickedDestinations.at(-1) ??
              destinationItems[0]?.address ??
              null
            }
            ariaLabel="Destinations"
            busy={destinationLoader.phase === "loading"}
            className="router-virtual-list"
            hasMore={false}
            isAddressChecked={(address) => inSalvo.has(address)}
            items={destinationItems}
            loadPage={destinationLoader.loadPage}
            onActiveAddressChange={setFocusedDestination}
            onActivateAddress={pickDestination}
            onToggleAddress={pickDestination}
            overscan={ROUTER_LIST_OVERSCAN}
            pageIdentity={`salvo-destinations:${show}:${String(destinationSearch)}`}
            renderRow={(destination) => (
              <DestinationRow
                destination={destination}
                draft={drafts.find(
                  (draft) => draft.destination === destination.address,
                )}
                selected={pickedDestinations.includes(destination.address)}
                selectedSource={pickedSource}
                showsLevels={showsLevels}
                sourceLabels={sourceLabels}
                stageDisabled={salvo === null}
                stagedLabel="In salvo"
                state={state}
                visibleLevels={configuredLevels}
              />
            )}
            rowHeight={ROUTER_DESTINATION_ROW_HEIGHT}
            selectedAddress={pickedDestinations.at(-1) ?? null}
            totalCount={destinationItems.length}
          />
          {show === "salvo" &&
          destinationSearch === null &&
          destinationItems.length === 0 &&
          destinationModel.hasPage ? (
            <div
              className="router-list-message"
              role="status"
              data-state="empty"
            >
              {salvo === null
                ? "Add a salvo to start."
                : `No destinations in ${salvo.name} yet. Show All to pick some.`}
            </div>
          ) : (
            <RouterListStatus
              busy={destinationLoader.phase === "loading"}
              hasPage={destinationModel.hasPage}
              itemCount={destinationItems.length}
              label="destinations"
              phase={destinationLoader.phase}
              search={destinationSearch}
              totalCount={destinationItems.length}
              onRetry={() =>
                destinationLoader.loadPage(destinationLoader.failedAfterAddress)
              }
            />
          )}
        </div>
      </section>
    </>
  );
}

function matches(address: number, label: string | null, search: string) {
  return (
    String(address).includes(search) ||
    (label !== null &&
      label.normalize("NFKC").toLocaleLowerCase("en-US").includes(search))
  );
}

/** The selected salvo's routes, one card each, as staged routes show on Patch. */
function SalvoTray({
  current,
  edit,
  salvo,
  sourceLabels,
  state,
}: {
  readonly current: (destination: number, level: number) => number | null;
  readonly edit: (edits: readonly SalvoEdit[]) => boolean;
  readonly salvo: Salvo | null;
  readonly sourceLabels: ReadonlyMap<number, string | null>;
  readonly state: RouterState;
}): React.JSX.Element {
  const mappings = salvo === null ? [] : salvoMappings(salvo);
  const remove = (mapping: SalvoMapping): void => {
    if (salvo === null) return;
    const row = salvo.rows.find(
      ({ destination }) => destination === mapping.destination,
    );
    const leavesNothing =
      row !== undefined &&
      row.routes.every(({ level }) => mapping.levels.includes(level));
    edit([
      leavesNothing
        ? {
            type: "remove-destination",
            salvoId: salvo.id,
            destination: mapping.destination,
          }
        : {
            type: "set-sources",
            salvoId: salvo.id,
            changes: [
              {
                target: { destination: mapping.destination, newRowId: uuid() },
                levels: mapping.levels,
                source: null,
              },
            ],
          },
    ]);
  };
  return (
    <section
      className="router-route-tray"
      aria-labelledby="router-salvo-tray-title"
      data-expanded={mappings.length > 0 ? "true" : "false"}
    >
      <div className="router-route-tray-bar">
        <h3 id="router-salvo-tray-title">
          {salvo === null ? (
            "Salvo"
          ) : (
            <>
              In <strong className="router-salvo-tray-name">{salvo.name}</strong>
            </>
          )}
        </h3>
        <div className="router-route-activity-content">
          {mappings.length === 0 ? (
            <div className="router-patch-guidance" role="status">
              {salvo === null
                ? "Add a salvo to start."
                : `Pick destinations and a source to add routes to ${salvo.name}.`}
            </div>
          ) : (
            <ul className="router-staged-list" aria-label="Salvo routes">
              {mappings.map((mapping) => {
                const onRouter = mapping.levels.every(
                  (level) => current(mapping.destination, level) === mapping.source,
                );
                const sourceName = sourceDisplayName(sourceLabels, mapping.source);
                const destinationName = destinationDisplayName(
                  state,
                  mapping.destination,
                );
                return (
                  <li
                    key={`${String(mapping.destination)}:${String(mapping.source)}`}
                    className="router-staged-card"
                    data-state={onRouter ? "confirmed" : "staged"}
                    aria-label={`${sourceName} to ${destinationName}, ${levelRangeLabel(mapping.levels)}${onRouter ? ", on the router" : ""}`}
                  >
                    <div className="router-staged-signal" aria-hidden="true">
                      <span
                        className="router-staged-endpoint"
                        data-side="source"
                      >
                        <strong>{sourceName}</strong>
                        <span className="router-address">
                          SRC {mapping.source}
                        </span>
                      </span>
                      <span className="router-staged-arrow">→</span>
                      <span
                        className="router-staged-endpoint"
                        data-side="destination"
                      >
                        <strong>{destinationName}</strong>
                        <span className="router-address">
                          DST {mapping.destination}
                        </span>
                      </span>
                    </div>
                    <span className="router-level-range">
                      {levelRangeLabel(mapping.levels)}
                    </span>
                    <span className="router-draft-status">
                      {onRouter ? "On router" : "Changes"}
                    </span>
                    <div className="router-staged-card-actions">
                      <button
                        className="router-icon-button"
                        type="button"
                        aria-label={`Take ${destinationName} ${levelRangeLabel(mapping.levels)} out of ${salvo!.name}`}
                        title="Take out of the salvo"
                        onClick={() => remove(mapping)}
                      >
                        <Trash2 aria-hidden="true" size={13} strokeWidth={1.8} />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

function SalvoSheetPane({
  destinations,
  edit,
  onFailure,
  onRowCount,
  onShowChange,
  salvo,
  show,
  showsLevels,
  sourceLabels,
  sources,
  state,
}: {
  readonly destinations: readonly {
    readonly address: number;
    readonly label: string | null;
  }[];
  readonly edit: (edits: readonly SalvoEdit[]) => boolean;
  readonly onFailure: ((message: string) => void) | undefined;
  readonly onRowCount: (salvo: Salvo, count: number) => void;
  readonly onShowChange: (show: SalvoSheetMode) => void;
  readonly salvo: Salvo | null;
  readonly show: SalvoSheetMode;
  readonly showsLevels: boolean;
  readonly sourceLabels: ReadonlyMap<number, string | null>;
  readonly sources: readonly RouterSourceEntry[];
  readonly state: RouterState;
}): React.JSX.Element {
  const [searchInput, setSearchInput] = useState("");
  const search = normalizedSearch(searchInput);
  const columns = useMemo(
    () => routesSheetColumns(state.levels, showsLevels),
    [showsLevels, state.levels],
  );
  return (
    <>
      <div className="router-pane-toolbar">
        <RouterSearchField
          label="Search destinations"
          placeholder="Search DST name or number"
          value={searchInput}
          onChange={setSearchInput}
        />
        <div className="router-salvo-sheet-controls">
          {show === "salvo" && salvo !== null ? (
            <SalvoRowCount
              count={salvo.rows.length}
              onChange={(count) => onRowCount(salvo, count)}
            />
          ) : null}
          <RouterSegment
            label="Show destinations"
            options={SALVO_SHOW_OPTIONS}
            value={show}
            onChange={onShowChange}
          />
        </div>
      </div>
      <div className="router-list-frame">
        {salvo === null ? (
          <div className="router-list-message" role="status" data-state="empty">
            Add a salvo to start.
          </div>
        ) : (
          <SalvoSheet
            columns={columns}
            destinations={destinations}
            edit={edit}
            mode={show}
            salvo={salvo}
            search={search}
            sourceLabels={sourceLabels}
            sources={sources}
            state={state}
            onError={(message) => onFailure?.(message)}
          />
        )}
        {salvo !== null && show === "salvo" && salvo.rows.length === 0 ? (
          <div className="router-list-message" role="status" data-state="empty">
            Set how many destinations {salvo.name} controls, or pick routes on
            All.
          </div>
        ) : null}
      </div>
    </>
  );
}

/** How many rows the salvo has: type a number, or − and +. */
function SalvoRowCount({
  count,
  onChange,
}: {
  readonly count: number;
  readonly onChange: (count: number) => void;
}): React.JSX.Element {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (): void => {
    if (draft === null) return;
    const value = Number(draft);
    setDraft(null);
    if (draft.trim() !== "" && Number.isFinite(value)) onChange(value);
  };
  return (
    <div className="router-salvo-count">
      <span>Destinations</span>
      <div
        className="router-zoom-control router-salvo-stepper"
        role="group"
        aria-label="Destinations in this salvo"
      >
        <button
          type="button"
          aria-label="One destination fewer"
          disabled={count === 0}
          onClick={() => onChange(count - 1)}
        >
          <Minus aria-hidden="true" size={14} strokeWidth={1.8} />
        </button>
        <input
          className="router-salvo-count-input"
          type="text"
          inputMode="numeric"
          aria-label="Number of destinations"
          value={draft ?? String(count)}
          onChange={(event) =>
            setDraft(event.currentTarget.value.replace(/[^\d]/gu, "").slice(0, 3))
          }
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Enter") commit();
            if (event.key === "Escape") setDraft(null);
            if (event.key === "ArrowUp") {
              event.preventDefault();
              onChange(count + 1);
            }
            if (event.key === "ArrowDown") {
              event.preventDefault();
              onChange(count - 1);
            }
          }}
          onBlur={commit}
        />
        <button
          type="button"
          aria-label="One destination more"
          disabled={count >= 256}
          onClick={() => onChange(count + 1)}
        >
          <Plus aria-hidden="true" size={14} strokeWidth={1.8} />
        </button>
      </div>
    </div>
  );
}
