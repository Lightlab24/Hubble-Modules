import { Trash2 } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { showUndo } from "./failure-toast.js";
import { KitSegmented, KitStepper } from "./kit-controls.js";
import { pinnedStrip } from "./pinned-strip.js";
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
  ROUTER_LIST_OVERSCAN,
  ROUTER_PAGE_SIZE,
  ROUTER_SEARCH_DELAY_MS,
  RouterLevelSelector,
  RouterListStatus,
  RouterPaneHeading,
  RouterSearchField,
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
import { useLevelNames } from "./level-names-client.js";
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
        ref={pinnedStrip}
        className="router-action-bar"
        data-hubble-strip="actions"
        aria-label="Salvo controls"
      >
        <div data-hubble-group>
          {presentation === "patch" ? (
            <button
              data-hubble-button="quiet"
              data-hubble-key="salvo-clear-selection"
              type="button"
              data-hubble-tip={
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
              disabledReason="Add a salvo first"
              label="Add"
              selectedLevels={pickLevels}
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
        <span data-hubble-spacer />
        <span data-hubble-strip-text className="router-take-summary">
          {selected === null || match === null
            ? "No salvo selected"
            : salvoMatchLabel(selected, match)}
        </span>
        <button
          className="router-take-button"
          data-hubble-button="main"
          data-hubble-key="salvo-recall"
          type="button"
          // Busy, not unavailable: the button keeps its look while the salvo goes out.
          data-busy-verb="Recalling"
          aria-busy={recalling ? "true" : undefined}
          data-hubble-tip={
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
          {selected === null ? "Recall" : `Recall ${selected.name}`}
        </button>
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
  // The list is Hubble's: one Tab stop, the arrow keys move between rows and Space chooses.
  // Enter or F2 renames and Delete deletes (with Undo). When a rename ends, focus goes back
  // to its row.
  const rowRefs = useRef(new Map<string, HTMLLIElement>());
  const wasRenaming = useRef<string | null>(null);
  useEffect(() => {
    const previous = wasRenaming.current;
    wasRenaming.current = renamingId;
    if (previous !== null && renamingId === null)
      rowRefs.current.get(previous)?.focus();
  }, [renamingId]);
  return (
    <section
      className="router-pane router-resource-pane router-salvo-pane"
      aria-labelledby="router-salvos-title"
    >
      <div data-hubble-strip="toolbar" role="toolbar" aria-label="Salvos tools">
        <div data-hubble-group>
          <span data-hubble-swatch />
          <h2 data-hubble-strip-title id="router-salvos-title">
            Salvos
          </h2>
          <span data-hubble-label>{list.length}</span>
        </div>
        <span data-hubble-spacer />
        <RouterSearchField
          id="salvos"
          label="Search salvos"
          placeholder="Search salvos"
          value={searchInput}
          onChange={setSearchInput}
        />
        <button
          data-hubble-button="other"
          data-hubble-key="add-salvo"
          type="button"
          data-hubble-tip={
            list.length >= 256 ? "256 salvos is the most there can be" : undefined
          }
          disabled={!loaded || list.length >= 256}
          onClick={onAdd}
        >
          Add salvo
        </button>
      </div>
      <div className="router-list-frame" data-hubble-region>
        <ul
          className="router-salvo-list"
          data-hubble-list
          data-hubble-region-content
          role="listbox"
          aria-label="Salvos"
        >
          {shown.map((salvo) => {
            const match = salvoRouterMatch(salvo, current);
            const live = salvoIsOnRouter(match);
            const selected = salvo.id === selectedId;
            return (
              <li
                key={salvo.id}
                role="option"
                aria-selected={selected}
                data-hubble-list-row
                data-hubble-key={`salvo-${salvo.id}`}
                data-hubble-tip="Double-click or press Enter to rename"
                ref={(element) => {
                  if (element === null) rowRefs.current.delete(salvo.id);
                  else rowRefs.current.set(salvo.id, element);
                }}
                onKeyDown={(event) => {
                  // Keys typed in the name field or on the row's own button are theirs.
                  if (event.target !== event.currentTarget) return;
                  const index = shown.findIndex(({ id }) => id === salvo.id);
                  if (event.key === "Enter" || event.key === "F2") {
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
                // Selection follows focus: Hubble's arrow keys, Home and End move focus, and the
                // sheet shows the salvo they reach, so Delete and Enter act on the salvo shown.
                onFocus={(event) => {
                  if (event.target === event.currentTarget && !selected)
                    onSelect(salvo.id);
                }}
                onClick={() => onSelect(salvo.id)}
                onDoubleClick={() => onRenameStart(salvo.id)}
              >
                <span data-hubble-swatch />
                {renamingId === salvo.id ? (
                  <SalvoNameInput
                    id={salvo.id}
                    name={salvo.name}
                    onCancel={onRenameCancel}
                    onCommit={(name) => onRename(salvo, name)}
                  />
                ) : (
                  <span data-hubble-list-label>{salvo.name}</span>
                )}
                <span data-hubble-list-trail>
                  <span data-hubble-list-note>{salvoSummary(salvo)}</span>
                  {live ? (
                    <span data-hubble-tag data-tone="healthy">
                      On router
                    </span>
                  ) : match.onRouter > 0 ? (
                    <span data-hubble-tag>
                      {String(match.onRouter)} of {String(match.total)} on
                      router
                    </span>
                  ) : null}
                  {selected ? (
                    <button
                      data-hubble-button="danger"
                      data-icon-only="true"
                      data-hubble-key={`salvo-${salvo.id}-delete`}
                      type="button"
                      aria-label={`Delete ${salvo.name}`}
                      data-hubble-tip={`Delete ${salvo.name}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        onDelete(salvo);
                      }}
                    >
                      <Trash2 aria-hidden="true" size={13} strokeWidth={1.8} />
                    </button>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
        {loaded && list.length === 0 ? (
          <div data-hubble-state="empty" role="status">
            <h3 data-hubble-state-title>No salvos yet</h3>
            <p data-hubble-state-body>
              A salvo is a set of routes recalled together. Add one to start.
            </p>
          </div>
        ) : null}
        {loaded && list.length > 0 && shown.length === 0 ? (
          <div data-hubble-state="empty" role="status">
            <h3 data-hubble-state-title>
              No salvos match '{searchInput.trim()}'
            </h3>
            <div data-hubble-state-actions>
              <button
                type="button"
                data-hubble-link
                data-hubble-key="clear-salvos-search"
                onClick={() => setSearchInput("")}
              >
                Clear search
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function SalvoNameInput({
  id,
  name,
  onCancel,
  onCommit,
}: {
  readonly id: string;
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
      data-hubble-field
      data-hubble-key={`salvo-${id}-name`}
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
        <div
          data-hubble-strip="toolbar"
          role="toolbar"
          aria-label="Sources tools"
        >
          <RouterPaneHeading
            id="router-salvo-sources-title"
            label="Sources"
            loadedCount={sourceModel.items.length}
            totalCount={sourceModel.totalCount}
          />
          <span data-hubble-spacer />
          <RouterSearchField
            id="salvo-sources"
            label="Search sources"
            placeholder="Search label or address"
            value={sourceSearchInput}
            onChange={setSourceSearchInput}
          />
        </div>
        <div className="router-list-frame" data-hubble-region>
          <VirtualRouterList
            activeAddress={
              focusedSource ?? pickedSource ?? sourceItems[0]?.address ?? null
            }
            ariaLabel="Sources"
            busy={sourceLoader.phase === "loading"}
            className="router-virtual-list"
            keyPrefix="salvo-source"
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
        <div
          data-hubble-strip="toolbar"
          role="toolbar"
          aria-label="Destinations tools"
        >
          <RouterPaneHeading
            id="router-salvo-destinations-title"
            label="Destinations"
            loadedCount={destinationModel.items.length}
            totalCount={destinationModel.totalCount}
          />
          <span data-hubble-spacer />
          <RouterSearchField
            id="salvo-destinations"
            label="Search destinations"
            placeholder="Search label or address"
            value={destinationSearchInput}
            onChange={setDestinationSearchInput}
          />
          <KitSegmented
            label="Show destinations"
            options={SALVO_SHOW_OPTIONS}
            value={show}
            onChange={onShowChange}
          />
        </div>
        <div className="router-list-frame" data-hubble-region>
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
            keyPrefix="salvo-destination"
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
            selectedAddress={pickedDestinations.at(-1) ?? null}
            totalCount={destinationItems.length}
          />
          {show === "salvo" &&
          destinationSearch === null &&
          destinationItems.length === 0 &&
          destinationModel.hasPage ? (
            <div data-hubble-state="empty" role="status">
              <h3 data-hubble-state-title>
                {salvo === null
                  ? "No salvo yet"
                  : `No destinations in ${salvo.name} yet`}
              </h3>
              <p data-hubble-state-body>
                {salvo === null
                  ? "Add a salvo to start."
                  : "Show All to pick some."}
              </p>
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
      <div data-hubble-strip="actions">
        <h2 data-hubble-strip-title id="router-salvo-tray-title">
          {salvo === null ? "Salvo" : `In ${salvo.name}`}
        </h2>
        <span data-hubble-strip-text role="status">
          {salvo === null
            ? "Add a salvo to start."
            : mappings.length === 0
              ? `Pick destinations and a source to add routes to ${salvo.name}.`
              : `${String(mappings.length)} ${mappings.length === 1 ? "route" : "routes"}`}
        </span>
      </div>
      {mappings.length === 0 ? null : (
        <ul
          className="router-staged-list"
          data-hubble-list
          role="list"
          aria-label="Salvo routes"
        >
          {mappings.map((mapping) => {
            const onRouter = mapping.levels.every(
              (level) => current(mapping.destination, level) === mapping.source,
            );
            const sourceName = sourceDisplayName(sourceLabels, mapping.source);
            const destinationName = destinationDisplayName(
              state,
              mapping.destination,
            );
            const key = `${String(mapping.destination)}:${String(mapping.source)}`;
            return (
              <li
                key={key}
                className="router-staged-card"
                data-hubble-list-row
                data-state={onRouter ? "confirmed" : "staged"}
                aria-label={`${sourceName} to ${destinationName}, ${levelRangeLabel(mapping.levels)}${onRouter ? ", on the router" : ""}`}
              >
                <span data-hubble-list-label aria-hidden="true">
                  {sourceName} → {destinationName}
                </span>
                <span data-hubble-list-note aria-hidden="true">
                  SRC {mapping.source} → DST {mapping.destination} ·{" "}
                  {levelRangeLabel(mapping.levels)}
                </span>
                <span data-hubble-list-trail>
                  <span
                    data-hubble-tag
                    data-tone={onRouter ? "healthy" : "neutral"}
                  >
                    {onRouter ? "On router" : "Changes"}
                  </span>
                  <button
                    data-hubble-button="danger"
                    data-icon-only="true"
                    data-hubble-key={`salvo-route-${key}-remove`}
                    type="button"
                    aria-label={`Take ${destinationName} ${levelRangeLabel(mapping.levels)} out of ${salvo!.name}`}
                    data-hubble-tip="Take out of the salvo"
                    onClick={() => remove(mapping)}
                  >
                    <Trash2 aria-hidden="true" size={13} strokeWidth={1.8} />
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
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
  // Level headings follow a rename at once.
  const levelNamesView = useLevelNames();
  const columns = useMemo(
    () => routesSheetColumns(state.levels, showsLevels),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [showsLevels, state.levels, levelNamesView],
  );
  const zoomSlot = useRef<HTMLSpanElement | null>(null);
  return (
    <>
      <div
        data-hubble-strip="toolbar"
        role="toolbar"
        aria-label="Salvo sheet tools"
      >
        <RouterSearchField
          id="salvo-sheet"
          label="Search destinations"
          placeholder="Search DST name or number"
          value={searchInput}
          onChange={setSearchInput}
        />
        <span data-hubble-spacer />
        {show === "salvo" && salvo !== null ? (
          <div data-hubble-group>
            <KitStepper
              label="Destinations"
              min={0}
              max={256}
              value={salvo.rows.length}
              onChange={(count) => onRowCount(salvo, count)}
            />
          </div>
        ) : null}
        <KitSegmented
          label="Show destinations"
          options={SALVO_SHOW_OPTIONS}
          value={show}
          onChange={onShowChange}
        />
        {/* Hubble draws the sheet's zoom control here. */}
        {salvo !== null ? <span ref={zoomSlot} /> : null}
      </div>
      <div className="router-list-frame" data-hubble-region>
        {salvo === null ? (
          <div data-hubble-state="empty" role="status">
            <h3 data-hubble-state-title>No salvo yet</h3>
            <p data-hubble-state-body>Add a salvo to start.</p>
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
            zoomSlot={zoomSlot}
          />
        )}
        {salvo !== null && show === "salvo" && salvo.rows.length === 0 ? (
          <div data-hubble-state="empty" role="status">
            <h3 data-hubble-state-title>{salvo.name} has no destinations yet</h3>
            <p data-hubble-state-body>
              Set how many destinations it controls, or pick routes on All.
            </p>
          </div>
        ) : null}
      </div>
    </>
  );
}
