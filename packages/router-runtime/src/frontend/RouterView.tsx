import {
  AlertTriangle,
  Cable,
  Check,
  CircleDashed,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Unplug,
} from "lucide-react";
import {
  type CSSProperties,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { ConnectionView } from "./connection-view.js";
import {
  MAX_ROUTER_BOOTSTRAP_CROSSPOINTS,
  MAX_ROUTER_PAGE_ENTRIES,
  MAX_ROUTER_SEARCH_LENGTH,
  type RouterDestinationEntry,
  type RouterSourceEntry,
} from "../page-contract.js";
import {
  connectionPresentationLabel,
  connectionPresentationStatus,
  multiLevelScopeLabel,
} from "./connection-view.js";
import {
  canTake,
  draftCounts,
  MAX_ROUTER_CACHED_PAGES_PER_RESOURCE,
  sourceAt,
  stagedBatchSource,
  type RouterDraftMapping,
  type RouterLoadedPage,
  type RouterState,
  type StagedRouteChangeOutcome,
} from "./router-state.js";
import {
  MAXIMUM_ROUTER_VIEW_ZOOM,
  MINIMUM_ROUTER_VIEW_ZOOM,
  loadRouterViewZoom,
  resetRouterViewZoom,
  resolveRouterViewZoomShortcut,
  saveRouterViewZoom,
  stepRouterViewZoom,
  type RouterViewZoom,
  type RouterViewZoomDirection,
} from "./router-view-zoom.js";
import type { RouterConnection } from "./use-router-state.js";
import {
  VirtualRouterList,
  type VirtualRouterSelectionGesture,
} from "./VirtualRouterList.js";
import { SettingSwitch } from "./SettingSwitch.js";
import { RouteSendQueue } from "./route-send-queue.js";
import { RoutesSheet } from "./RoutesSheet.js";
import {
  draftRouteOverlays,
  draftsNeedingAttention,
  routeCellKey,
  routePickFromEdit,
  routeSendOutcome,
  routesSheetColumns,
  routesSheetRowsMatching,
  sourceChoices,
  stagedChangesFromEdit,
  type RouteEditBatch,
  type RoutePick,
} from "./routes-sheet-model.js";
import "./router.css";
import { routerZoomStorage } from "./zoom-storage.js";
import type { SalvoModel } from "./salvo-client.js";
import { SalvosWorkspace } from "./SalvosView.js";
import type { NamesModel } from "./names-client.js";
import { NamesWorkspace } from "./NamesView.js";

const SHEET_STAGING_REFUSALS: Partial<
  Record<StagedRouteChangeOutcome, string>
> = {
  unavailable:
    "Routes are still being sent. Wait for them to finish before staging more.",
  invalid: "Those values aren't sources on this router, so nothing was staged.",
  capacity:
    "One Take can send up to 256 routes and 4,096 crosspoints, so nothing was staged.",
};

export const ROUTER_PAGE_SIZE = MAX_ROUTER_PAGE_ENTRIES;
const ROUTER_FILTER_REFRESH_DELAY_MS = 50;
export const ROUTER_SEARCH_DELAY_MS = 50;
export const ROUTER_SOURCE_ROW_HEIGHT = 44;
export const ROUTER_DESTINATION_ROW_HEIGHT = 36;
export const ROUTER_LIST_OVERSCAN = 6;

/** How routes show. "routes" is the Spreadsheet; saved preferences keep that name. */
export type RouterPageView = "patch" | "routes";
/** What the page shows: live routes, or saved salvos or the router's names (Ross only). */
export type RouterPageTab = "routes" | "salvos" | "names";

/** What this router's Patch view calls a level with no reported source. */
export const NoRouteLabelContext = createContext("Unknown");
export const UNASSIGNED_LABEL = "Unassigned";

const ROUTER_PAGE_VIEWS: readonly {
  readonly id: RouterPageView;
  readonly label: string;
}[] = [
  { id: "patch", label: "Patch" },
  { id: "routes", label: "Spreadsheet" },
];

const ROUTER_PAGE_TABS: readonly {
  readonly id: RouterPageTab;
  readonly label: string;
}[] = [
  { id: "routes", label: "Routes" },
  { id: "salvos", label: "Salvos" },
  { id: "names", label: "Names" },
];

type OperatingRouterConnectionView =
  | Extract<
      ConnectionView,
      { readonly type: "ross-ultrix-ogp" | "evertz-quartz" }
    >
  | Extract<
      ConnectionView,
      { readonly type: "blackmagic-videohub" | "aja-kumo" }
    >;

export interface RouterViewProps {
  /** The router module's own version, shown beside the page's name. */
  readonly moduleVersion?: string;
  readonly connections: readonly ConnectionView[];
  readonly selectedConnectionId: string | null;
  readonly onConnectionChange: (connectionId: string) => void;
  readonly onRefreshRouterNames?: () => void;
  readonly refreshingRouterNames?: boolean;
  readonly router: RouterConnection;
  /** Route each Router page selection at once instead of staging it for Take. */
  readonly automaticTake?: boolean;
  /** Omit to hide the Router page Automatic Take switch. */
  readonly onAutomaticTakeChange?: (enabled: boolean) => void;
  /** Show why a route from the Routes sheet didn't happen. */
  readonly onRouteFailure?: (message: string) => void;
  /** The view this page opens on. */
  readonly initialPageView?: RouterPageView;
  /** Called when the operator picks a different view. */
  readonly onPageViewChange?: (view: RouterPageView) => void;
  /** False in a window that shows one view only: no switches. */
  readonly showViewTabs?: boolean;
  /** Saved salvos. Without them the page has no Salvos tab. */
  readonly salvos?: SalvoModel | null;
  /** The router's own names. Without them the page has no Names tab. */
  readonly names?: NamesModel | null;
  /** The tab this page opens on. */
  readonly initialTab?: RouterPageTab;
  /** Called when the operator picks Routes, Salvos or Names. */
  readonly onTabChange?: (tab: RouterPageTab) => void;
  /** A window that shows one tab only, such as Salvos from the sidebar. */
  readonly fixedTab?: RouterPageTab | null;
}

interface RouterListModel<T> {
  readonly items: readonly T[];
  readonly totalCount: number;
  readonly hasPage: boolean;
  readonly hasMore: boolean;
  readonly itemOffset: number;
  readonly nextAfterAddress: number | null;
}

type RouterPageLoadPhase = "idle" | "loading" | "failed";

interface RouterPageLoadState {
  readonly afterAddress: number | null;
  readonly identity: string;
  readonly phase: RouterPageLoadPhase;
}

interface RouterRouteDeltaEndpoint {
  readonly address: number;
  readonly name: string;
}

interface SourceRouteDelta {
  readonly additions: readonly RouterRouteDeltaEndpoint[];
  readonly removals: readonly RouterRouteDeltaEndpoint[];
}

export function RouterView({
  moduleVersion,
  connections,
  selectedConnectionId,
  onConnectionChange,
  onRefreshRouterNames = () => undefined,
  refreshingRouterNames = false,
  router,
  automaticTake = false,
  onAutomaticTakeChange,
  onRouteFailure,
  initialPageView = "patch",
  onPageViewChange,
  showViewTabs = true,
  salvos = null,
  names = null,
  initialTab = "routes",
  onTabChange,
  fixedTab = null,
}: RouterViewProps): React.JSX.Element {
  const [pageView, setPageView] = useState<RouterPageView>(initialPageView);
  const [chosenTab, setChosenTab] = useState<RouterPageTab>(initialTab);
  const wantedTab = fixedTab ?? chosenTab;
  const tab: RouterPageTab =
    (wantedTab === "salvos" && salvos === null) ||
    (wantedTab === "names" && names === null)
      ? "routes"
      : wantedTab;
  const pageTabs = useMemo(
    () =>
      ROUTER_PAGE_TABS.filter(
        ({ id }) =>
          id === "routes" ||
          (id === "salvos" && salvos !== null) ||
          (id === "names" && names !== null),
      ),
    [names, salvos],
  );
  const [routerViewZoom, setRouterViewZoom] = useState<RouterViewZoom>(() =>
    loadRouterViewZoom(routerZoomStorage),
  );
  const routerConnections = useMemo(
    () => connections.filter(isEnabledOperatingRouterConnection),
    [connections],
  );
  const selectedConnection = routerConnections.find(
    ({ connectionId }) => connectionId === selectedConnectionId,
  );
  const state =
    selectedConnection === undefined ||
    router.state?.connectionId !== selectedConnection.connectionId
      ? null
      : router.state;

  useEffect(() => {
    if (selectedConnectionId === null && routerConnections.length === 1) {
      const soleConnection = routerConnections[0];
      if (soleConnection !== undefined)
        onConnectionChange(soleConnection.connectionId);
    }
  }, [onConnectionChange, routerConnections, selectedConnectionId]);

  useEffect(() => {
    saveRouterViewZoom(routerZoomStorage, routerViewZoom);
  }, [routerViewZoom]);

  useEffect(() => {
    const handleRouterViewZoomShortcut = (event: KeyboardEvent): void => {
      const shortcut = resolveRouterViewZoomShortcut(event);
      if (shortcut === null) return;

      event.preventDefault();
      event.stopPropagation();
      setRouterViewZoom((current) =>
        shortcut === "reset"
          ? resetRouterViewZoom()
          : stepRouterViewZoom(current, shortcut),
      );
    };

    window.addEventListener("keydown", handleRouterViewZoomShortcut, true);
    return () => {
      window.removeEventListener("keydown", handleRouterViewZoomShortcut, true);
    };
  }, []);

  const changeRouterViewZoom = useCallback(
    (direction: RouterViewZoomDirection): void => {
      setRouterViewZoom((current) => stepRouterViewZoom(current, direction));
    },
    [],
  );

  const refreshEnabled =
    state !== null &&
    state.selection.destination !== null &&
    state.transport === "connected" &&
    state.sync === "ready" &&
    !state.resyncRequired;

  return (
    <section
      id="hubble-router-panel"
      className="router-view"
      aria-label="Router"
      aria-labelledby="hubble-router-tab"
      data-router-zoom={routerViewZoom}
      style={
        {
          "--router-view-zoom": String(routerViewZoom / 100),
        } as CSSProperties
      }
    >
      <header className="router-header">
        <div className="router-title-block">
          <span className="router-eyebrow">
            {selectedConnection?.type === "blackmagic-videohub" ||
            selectedConnection?.type === "aja-kumo"
              ? selectedConnection.type === "aja-kumo"
                ? "AJA KUMO"
                : "Blackmagic Videohub"
              : selectedConnection?.type === "ross-ultrix-ogp" ||
                  selectedConnection?.type === "evertz-quartz"
                ? selectedConnection.type === "evertz-quartz"
                  ? "Evertz Quartz"
                  : "Ross Ultrix"
                : "Router"}
          </span>
          <h2>
            Router
            {moduleVersion ? (
              <>
                {" "}
                <span className="router-version">v{moduleVersion}</span>
              </>
            ) : null}
          </h2>
          {selectedConnection?.type === "ross-ultrix-ogp" ||
          selectedConnection?.type === "evertz-quartz" ? (
            <MultiLevelScopeSummary connection={selectedConnection} />
          ) : selectedConnection?.type === "blackmagic-videohub" ||
            selectedConnection?.type === "aja-kumo" ? (
            <VideohubScopeSummary
              connection={selectedConnection}
              state={state}
            />
          ) : null}
        </div>

        {routerConnections.length === 1 ? (
          // One connection is not a choice: its name, as text.
          <div className="router-connection-control">
            <span>Router connection</span>
            <strong className="router-connection-name">
              {routerConnections[0]!.name}
            </strong>
          </div>
        ) : (
        <label className="router-connection-control">
          <span>Router connection</span>
          <select
            aria-label="Router connection"
            value={selectedConnection?.connectionId ?? ""}
            disabled={routerConnections.length === 0}
            onChange={(event) => {
              if (event.currentTarget.value !== "")
                onConnectionChange(event.currentTarget.value);
            }}
          >
            <option value="" disabled>
              Choose connection
            </option>
            {routerConnections.map((connection) => (
              <option
                key={connection.connectionId}
                value={connection.connectionId}
              >
                {connection.name}
              </option>
            ))}
          </select>
        </label>
        )}

        <div className="router-status-group">
          {selectedConnection?.simulated === true ? (
            <RouterSimulatedBadge />
          ) : null}
          <RouterPhaseStatus state={state} status={router.status} />
        </div>

        <RouterZoomControl
          value={routerViewZoom}
          onChange={changeRouterViewZoom}
          onReset={() => {
            setRouterViewZoom(resetRouterViewZoom());
          }}
        />

        <button
          className="router-control-button router-header-action"
          type="button"
          data-hubble-button="other"
          aria-label={
            refreshingRouterNames ? "Refreshing names" : "Refresh router names"
          }
          title={
            refreshingRouterNames ? "Refreshing names" : "Refresh router names"
          }
          // Busy keeps the button's look and its place in the tab order; a second press waits.
          aria-busy={refreshingRouterNames}
          disabled={routerConnections.length === 0}
          onClick={() => {
            if (!refreshingRouterNames) onRefreshRouterNames?.();
          }}
        >
          <RefreshCw
            aria-hidden="true"
            data-spinning={refreshingRouterNames}
            size={14}
            strokeWidth={1.8}
          />
          <span className="router-header-action-label">
            {refreshingRouterNames ? "Refreshing names" : "Refresh router names"}
          </span>
        </button>

        <button
          className="router-control-button router-header-action router-refresh-button"
          type="button"
          data-hubble-button="other"
          aria-label="Refresh selected destinations"
          title={
            refreshEnabled
              ? "Refresh selected destinations"
              : state?.selection.destination == null
                ? "Select a destination first"
                : "Not available until the router is connected"
          }
          disabled={!refreshEnabled}
          onClick={() => {
            router.refreshSelectedDestinations();
          }}
        >
          <RefreshCw aria-hidden="true" size={14} strokeWidth={1.8} />
          <span className="router-header-action-label">
            Refresh selected destinations
          </span>
        </button>
      </header>

      {showViewTabs ? (
        <div className="router-view-tabs" role="toolbar" aria-label="Router views">
          {pageTabs.length > 1 && fixedTab === null ? (
            <RouterSegment
              label="Show"
              options={pageTabs}
              value={tab}
              onChange={(id) => {
                setChosenTab(id);
                onTabChange?.(id);
              }}
            />
          ) : null}
          {/* Names is one sheet for each list: there is no Patch form of it. */}
          {tab === "names" ? null : (
            <RouterSegment
              label="Show as"
              options={ROUTER_PAGE_VIEWS}
              value={pageView}
              onChange={(id) => {
                setPageView(id);
                onPageViewChange?.(id);
              }}
            />
          )}
        </div>
      ) : null}

      <NoRouteLabelContext.Provider
        value={
          selectedConnection?.type === "ross-ultrix-ogp"
            ? UNASSIGNED_LABEL
            : "Unknown"
        }
      >
        <RouterBody
          automaticTake={automaticTake}
          onRouteFailure={onRouteFailure}
          salvos={tab === "salvos" ? salvos : null}
          names={tab === "names" ? names : null}
          view={pageView}
          connectionCount={routerConnections.length}
          selectedConnection={selectedConnection}
          router={router}
          state={state}
          onAutomaticTakeChange={onAutomaticTakeChange}
        />
      </NoRouteLabelContext.Provider>
    </section>
  );
}

/** Two or three choices side by side, one picked: Routes | Salvos and Patch | Spreadsheet. */
export function RouterSegment<T extends string>({
  label,
  onChange,
  options,
  value,
}: {
  readonly label: string;
  readonly onChange: (value: T) => void;
  readonly options: readonly { readonly id: T; readonly label: string }[];
  readonly value: T;
}): React.JSX.Element {
  return (
    <div className="router-segment" role="group" aria-label={label}>
      {options.map(({ id, label: optionLabel }) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => {
            if (id !== value) onChange(id);
          }}
        >
          {optionLabel}
        </button>
      ))}
    </div>
  );
}

function RouterZoomControl({
  onChange,
  onReset,
  value,
}: {
  readonly onChange: (direction: RouterViewZoomDirection) => void;
  readonly onReset: () => void;
  readonly value: RouterViewZoom;
}): React.JSX.Element {
  return (
    <div className="router-zoom-control" role="group" aria-label="Router zoom">
      <button
        type="button"
        aria-label="Zoom out of Router"
        title="Zoom out (⌘− / Ctrl−)"
        disabled={value <= MINIMUM_ROUTER_VIEW_ZOOM}
        onClick={() => {
          onChange("decrease");
        }}
      >
        <Minus aria-hidden="true" size={14} strokeWidth={1.8} />
      </button>
      <button
        className="router-zoom-reset"
        type="button"
        aria-label="Reset Router zoom to 100%"
        title="Reset zoom to 100% (⌘0 / Ctrl0)"
        onClick={onReset}
      >
        <output aria-label="Router zoom value" aria-live="polite">
          {value}%
        </output>
      </button>
      <button
        type="button"
        aria-label="Zoom in to Router"
        title="Zoom in (⌘+ / Ctrl+)"
        disabled={value >= MAXIMUM_ROUTER_VIEW_ZOOM}
        onClick={() => {
          onChange("increase");
        }}
      >
        <Plus aria-hidden="true" size={14} strokeWidth={1.8} />
      </button>
    </div>
  );
}

function RouterBody({
  automaticTake,
  connectionCount,
  onAutomaticTakeChange,
  onRouteFailure,
  salvos,
  names,
  selectedConnection,
  router,
  state,
  view,
}: {
  readonly automaticTake: boolean;
  readonly onRouteFailure: ((message: string) => void) | undefined;
  readonly salvos: SalvoModel | null;
  readonly names: NamesModel | null;
  readonly view: RouterPageView;
  readonly onAutomaticTakeChange: ((enabled: boolean) => void) | undefined;
  readonly connectionCount: number;
  readonly selectedConnection: OperatingRouterConnectionView | undefined;
  readonly router: RouterConnection;
  readonly state: RouterState | null;
}): React.JSX.Element {
  if (connectionCount === 0) {
    return (
      <RouterEmptyState icon="unplugged" title="No Router connection available">
        Add or enable a router module in Module Connections for this workspace
        to view and patch routes.
      </RouterEmptyState>
    );
  }

  if (selectedConnection === undefined) {
    return (
      <RouterEmptyState icon="cable" title="Choose a Router connection">
        Select an enabled router connection to see its routes.
      </RouterEmptyState>
    );
  }

  if (router.status === "failed") {
    return (
      <RouterEmptyState icon="warning" title="Router not connected">
        The routes could not be loaded. Check the connection, then try again.
        <button
          className="router-control-button"
          data-hubble-button="other"
          type="button"
          onClick={() => {
            router.reconnect();
          }}
        >
          Try again
        </button>
      </RouterEmptyState>
    );
  }

  if (state === null || router.status === "connecting") {
    return (
      <RouterEmptyState icon="loading" title="Connecting to router">
        Loading sources, destinations and routes.
      </RouterEmptyState>
    );
  }

  if (names !== null)
    return (
      <NamesWorkspace
        key={state.connectionId}
        names={names}
        onFailure={onRouteFailure}
        searchField={RouterSearchField}
      />
    );

  if (salvos !== null)
    return (
      <SalvosWorkspace
        key={state.connectionId}
        onFailure={onRouteFailure}
        presentation={view}
        router={router}
        salvos={salvos}
        showsLevels={
          selectedConnection.type !== "blackmagic-videohub" &&
          selectedConnection.type !== "aja-kumo"
        }
        state={state}
      />
    );

  return (
    <RouterWorkspace
      key={state.connectionId}
      automaticTake={automaticTake}
      onAutomaticTakeChange={onAutomaticTakeChange}
      onRouteFailure={onRouteFailure}
      view={view}
      destinationLocks={
        selectedConnection.type === "evertz-quartz"
          ? selectedConnection.destinationLocks
          : undefined
      }
      router={router}
      showsLevels={
        selectedConnection.type !== "blackmagic-videohub" &&
        selectedConnection.type !== "aja-kumo"
      }
      state={state}
    />
  );
}

/**
 * The addresses in use on an Ultrix or Quartz. An Ultrix says how many it has, so the range is
 * what Hubble loaded, with the router's total beside it when a setting holds some back.
 */
function MultiLevelScopeSummary({
  connection,
}: {
  readonly connection: Extract<
    ConnectionView,
    { readonly type: "ross-ultrix-ogp" | "evertz-quartz" }
  >;
}): React.JSX.Element {
  const sources = multiLevelScopeLabel(
    "Sources",
    connection.effectiveSourceCount ?? connection.sourceLimit ?? null,
    connection.detectedSourceCount,
  );
  const destinations = multiLevelScopeLabel(
    "Destinations",
    connection.effectiveDestinationCount ?? connection.destinationLimit ?? null,
    connection.detectedDestinationCount,
  );
  const levels = `Levels 1–${String(connection.levels)}`;
  return (
    <span
      className="router-scope-summary"
      aria-label={
        connection.type === "evertz-quartz"
          ? "Configured Quartz range"
          : "Configured OGP range"
      }
      title={`Watching ${sources.toLowerCase()}, ${destinations.toLowerCase()}, ${levels.toLowerCase()}`}
    >
      {sources} · {destinations} · {levels}
    </span>
  );
}

function VideohubScopeSummary({
  connection,
  state,
}: {
  readonly connection: Extract<
    ConnectionView,
    { readonly type: "blackmagic-videohub" | "aja-kumo" }
  >;
  readonly state: RouterState | null;
}): React.JSX.Element {
  const sourceCount = videohubScopeCount(
    connection.effectiveSourceCount,
    connection.detectedSourceCount,
    connection.sourceLimit ?? null,
    state?.knownSourceCount ?? 0,
  );
  const destinationCount = videohubScopeCount(
    connection.effectiveDestinationCount,
    connection.detectedDestinationCount,
    connection.destinationLimit ?? null,
    state?.knownDestinationCount ?? 0,
  );
  const sourceScope = routerScopeLabel("Sources", sourceCount);
  const destinationScope = routerScopeLabel("Destinations", destinationCount);
  const modelName = connection.modelName ?? "Blackmagic Videohub";

  return (
    <span
      className="router-scope-summary"
      aria-label="Active Videohub range"
      title={`${modelName} · Watching ${sourceScope.toLowerCase()}, ${destinationScope.toLowerCase()}`}
    >
      {sourceScope} · {destinationScope}
    </span>
  );
}

function videohubScopeCount(
  effectiveCount: number | null,
  detectedCount: number | null,
  configuredLimit: number | null,
  synchronizedCount: number,
): number | null {
  if (effectiveCount !== null) return effectiveCount;
  if (detectedCount !== null) {
    return configuredLimit === null
      ? detectedCount
      : Math.min(detectedCount, configuredLimit);
  }
  if (configuredLimit !== null) return configuredLimit;
  return synchronizedCount > 0 ? synchronizedCount : null;
}

function routerScopeLabel(
  label: "Destinations" | "Sources",
  count: number | null,
): string {
  return count === null ? `${label} detecting` : `${label} 1–${String(count)}`;
}

function RouterEmptyState({
  children,
  icon,
  title,
}: {
  readonly children: React.ReactNode;
  readonly icon: "cable" | "loading" | "unplugged" | "warning";
  readonly title: string;
}): React.JSX.Element {
  return (
    <div
      className="router-empty-state"
      role={icon === "warning" ? "alert" : "status"}
      data-state={icon}
    >
      <span className="router-empty-icon" aria-hidden="true">
        {icon === "unplugged" ? (
          <Unplug size={24} />
        ) : icon === "warning" ? (
          <AlertTriangle size={24} />
        ) : icon === "loading" ? (
          <CircleDashed size={24} />
        ) : (
          <Cable size={24} />
        )}
      </span>
      <h3>{title}</h3>
      <div className="router-empty-body">{children}</div>
    </div>
  );
}

function RouterWorkspace({
  automaticTake,
  destinationLocks,
  onAutomaticTakeChange,
  onRouteFailure,
  router,
  showsLevels,
  state,
  view,
}: {
  readonly automaticTake: boolean;
  readonly onRouteFailure: ((message: string) => void) | undefined;
  readonly view: RouterPageView;
  readonly onAutomaticTakeChange: ((enabled: boolean) => void) | undefined;
  readonly destinationLocks?:
    | readonly { destination: number; owner: number }[]
    | undefined;
  readonly router: RouterConnection;
  readonly showsLevels: boolean;
  readonly state: RouterState;
}): React.JSX.Element {
  const [sourceSearchInput, setSourceSearchInput] = useState("");
  const [destinationSearchInput, setDestinationSearchInput] = useState("");
  const [sheetSearchInput, setSheetSearchInput] = useState("");
  const [fedOnly, setFedOnly] = useState(false);
  const [focusedSource, setFocusedSource] = useState<number | null>(null);
  const [focusedDestination, setFocusedDestination] = useState<number | null>(
    null,
  );
  const configuredLevels = useMemo(
    () => Array.from({ length: state.levels }, (_, index) => index + 1),
    [state.levels],
  );
  const [viewLevelSelection, setViewLevelSelection] = useState<number | null>(
    configuredLevels[0] ?? null,
  );
  const viewLevel =
    viewLevelSelection !== null && configuredLevels.includes(viewLevelSelection)
      ? viewLevelSelection
      : null;
  const visibleLevels = useMemo(
    () => (viewLevel === null ? configuredLevels : [viewLevel]),
    [configuredLevels, viewLevel],
  );
  const [stagingLevels, setStagingLevels] =
    useState<readonly number[]>(configuredLevels);
  const previousConfiguredLevelsRef = useRef(configuredLevels);
  const [levelSelectorOpen, setLevelSelectorOpen] = useState(false);
  const [pendingRouteReplacement, setPendingRouteReplacement] = useState<
    number | null
  >(null);
  const [replaceSourceCandidate, setReplaceSourceCandidate] = useState<
    number | null
  >(null);
  const [clearStagedOpen, setClearStagedOpen] = useState(false);
  const destinationSelectionAnchorRef = useRef<number | null>(null);
  const sheetActive = view === "routes";
  const debouncedSourceSearch = normalizedSearch(
    useDebouncedValue(sourceSearchInput, ROUTER_SEARCH_DELAY_MS),
  );
  const debouncedDestinationSearch = normalizedSearch(
    useDebouncedValue(destinationSearchInput, ROUTER_SEARCH_DELAY_MS),
  );
  // The sheet has its own search, so one left in the Patch view must not filter it.
  const sourceSearch = sheetActive ? null : debouncedSourceSearch;
  const destinationSearch = sheetActive ? null : debouncedDestinationSearch;
  const selectedSource = state.selection.source;
  const truthReady = routeTruthIsReady(state);

  useEffect(() => {
    const previousConfiguredLevels = previousConfiguredLevelsRef.current;
    if (numberArraysEqual(previousConfiguredLevels, configuredLevels)) return;
    previousConfiguredLevelsRef.current = configuredLevels;
    setStagingLevels((current) => {
      const next = numberArraysEqual(current, previousConfiguredLevels)
        ? configuredLevels
        : current.filter((level) => configuredLevels.includes(level));
      return numberArraysEqual(current, next) ? current : next;
    });
  }, [configuredLevels]);

  const [previousTruthReady, setPreviousTruthReady] = useState(truthReady);
  if (previousTruthReady !== truthReady) {
    setPreviousTruthReady(truthReady);
    if (!truthReady) {
      setFedOnly(false);
      setLevelSelectorOpen(false);
      setPendingRouteReplacement(null);
      setReplaceSourceCandidate(null);
      setClearStagedOpen(false);
    }
  }
  useEffect(() => {
    if (!truthReady) destinationSelectionAnchorRef.current = null;
  }, [truthReady]);
  const fedOnlyActive =
    !sheetActive && fedOnly && selectedSource !== null && truthReady;
  const destinationSourceFilter = fedOnlyActive ? selectedSource : null;
  const destinationQueryLevels = useMemo(
    () =>
      destinationSourceFilter === null || viewLevel === null
        ? []
        : ([viewLevel] satisfies readonly number[]),
    [destinationSourceFilter, viewLevel],
  );

  const sourceModel = useMemo(
    () => sourceListModel(state, sourceSearch),
    [sourceSearch, state],
  );
  const destinationModel = useMemo(
    () =>
      destinationListModel(
        state,
        destinationSearch,
        destinationSourceFilter,
        destinationQueryLevels,
      ),
    [destinationQueryLevels, destinationSearch, destinationSourceFilter, state],
  );
  const sourceLabels = useMemo(() => sourceLabelMap(state), [state]);
  const sourceRouteDeltas = useMemo(
    () => sourceRouteDeltaMap(state, visibleLevels),
    [state, visibleLevels],
  );
  const sourceRouteDestinations = useMemo(
    () => sourceRouteDestinationMap(state, visibleLevels),
    [state, visibleLevels],
  );
  const selectedDestinationSources = useMemo(() => {
    const destination = state.selection.destination;
    if (destination === null || !truthReady) return new Set<number>();
    const entry = destinationForAddress(state, destination);
    return new Set(
      entry?.routes
        .filter(({ level }) => visibleLevels.includes(level))
        .map(({ source }) => source) ?? [],
    );
  }, [state, truthReady, visibleLevels]);
  const sourceRequestIdentity = pageRequestIdentity(state, "sources", {
    levels: [],
    search: sourceSearch,
    source: null,
  });
  const sourceListIdentity = pageListIdentity(state, "sources", {
    levels: [],
    search: sourceSearch,
    source: null,
  });
  const destinationRequestIdentity = pageRequestIdentity(
    state,
    "destinations",
    {
      levels: destinationQueryLevels,
      search: destinationSearch,
      source: destinationSourceFilter,
    },
  );
  const destinationListIdentity = pageListIdentity(state, "destinations", {
    levels: destinationQueryLevels,
    search: destinationSearch,
    source: destinationSourceFilter,
  });
  const destinationPageSize = destinationPageLimit(state.levels);
  const batchSource = stagedBatchSource(state.drafts);
  const counts = draftCounts(state);
  const hasActiveTake = state.drafts.some((draft) =>
    draft.targets.some(
      ({ status }) => status === "submitting" || status === "pending",
    ),
  );
  const canStageWithSource = useCallback(
    (source: number): boolean =>
      stagingLevels.length > 0 &&
      truthReady &&
      !hasActiveTake &&
      (batchSource === null || batchSource === source),
    [batchSource, hasActiveTake, stagingLevels.length, truthReady],
  );
  const canStartStage =
    stagingLevels.length > 0 && truthReady && !hasActiveTake;
  const stageDisabled =
    selectedSource === null || !canStageWithSource(selectedSource);

  const toggleStagingLevel = useCallback(
    (level: number, checked: boolean): void => {
      setStagingLevels((current) =>
        checked
          ? [...new Set([...current, level])].sort(
              (left, right) => left - right,
            )
          : current.filter((candidate) => candidate !== level),
      );
    },
    [],
  );

  /** True when this call staged the pair. */
  const stagePair = useCallback(
    (source: number, destination: number): boolean => {
      if (!canStageWithSource(source)) return false;
      const existing = state.drafts.find(
        (draft) => draft.destination === destination,
      );
      if (
        existing?.status === "staged" &&
        existing.source === source &&
        numberArraysEqual(existing.levels, stagingLevels)
      ) {
        return false;
      }
      if (existing !== undefined) {
        setPendingRouteReplacement(destination);
        return false;
      }
      router.stageMapping({ source, destination, levels: stagingLevels });
      return true;
    },
    [canStageWithSource, router, stagingLevels, state.drafts],
  );

  /** True when this call staged the pair. */
  const replaceStagedPair = useCallback(
    (source: number, destination: number): boolean => {
      if (!canStartStage) return false;
      const onlyDraft = state.drafts.length === 1 ? state.drafts[0] : undefined;
      if (
        onlyDraft?.status === "staged" &&
        onlyDraft.source === source &&
        onlyDraft.destination === destination &&
        numberArraysEqual(onlyDraft.levels, stagingLevels)
      ) {
        return automaticTake;
      }
      router.clearStaged();
      router.stageMapping({ source, destination, levels: stagingLevels });
      setPendingRouteReplacement(null);
      return true;
    },
    [automaticTake, canStartStage, router, stagingLevels, state.drafts],
  );

  // A click that arrives while a take is still running routes once it settles.
  const deferredAutomaticTakeRef = useRef<{
    readonly source: number;
    readonly destination: number;
  } | null>(null);

  /** With Automatic Take on, route what a click staged and keep its destination. */
  const takeStagedAutomatically = useCallback(
    (destination: number): void => {
      if (!automaticTake) return;
      void router.submitTake();
      // Take clears the selection; keep the destination so the next source routes to it.
      router.selectDestination(destination);
      destinationSelectionAnchorRef.current = destination;
    },
    [automaticTake, router],
  );

  const routePair = useCallback(
    (source: number, destination: number): void => {
      if (replaceStagedPair(source, destination)) {
        deferredAutomaticTakeRef.current = null;
        takeStagedAutomatically(destination);
      } else if (automaticTake && hasActiveTake) {
        deferredAutomaticTakeRef.current = { source, destination };
      }
    },
    [automaticTake, hasActiveTake, replaceStagedPair, takeStagedAutomatically],
  );

  useEffect(() => {
    const deferred = deferredAutomaticTakeRef.current;
    if (deferred === null) return;
    if (!automaticTake) {
      deferredAutomaticTakeRef.current = null;
      return;
    }
    if (hasActiveTake || !truthReady) return;
    deferredAutomaticTakeRef.current = null;
    const blocked = state.drafts.some(
      ({ status }) => status === "failed" || status === "conflict",
    );
    // Route it only if the operator still has that pair selected.
    if (
      !blocked &&
      state.selection.source === deferred.source &&
      state.selection.destination === deferred.destination
    )
      routePair(deferred.source, deferred.destination);
  }, [
    automaticTake,
    hasActiveTake,
    routePair,
    state.drafts,
    state.selection.destination,
    state.selection.source,
    truthReady,
  ]);

  const activateSource = useCallback(
    (source: number): void => {
      const destination = state.selection.destination;
      router.selectSource(source);
      destinationSelectionAnchorRef.current = destination;
      if (destination !== null) {
        routePair(source, destination);
      } else if (
        batchSource !== null &&
        batchSource !== source &&
        !hasActiveTake
      ) {
        router.clearStaged();
      }
    },
    [
      batchSource,
      hasActiveTake,
      routePair,
      router,
      state.selection.destination,
    ],
  );

  const activateDestination = useCallback(
    (destination: number, gesture: VirtualRouterSelectionGesture): void => {
      router.selectDestination(destination);
      if (selectedSource === null) {
        destinationSelectionAnchorRef.current = destination;
        return;
      }

      if (gesture.range) {
        const anchor = destinationSelectionAnchorRef.current;
        const anchorIndex = destinationModel.items.findIndex(
          ({ address }) => address === anchor,
        );
        const destinationIndex = destinationModel.items.findIndex(
          ({ address }) => address === destination,
        );
        if (anchorIndex < 0 || destinationIndex < 0) {
          destinationSelectionAnchorRef.current = destination;
          routePair(selectedSource, destination);
          return;
        }
        const firstIndex = Math.min(anchorIndex, destinationIndex);
        const lastIndex = Math.max(anchorIndex, destinationIndex);
        let staged = false;
        for (const item of destinationModel.items.slice(
          firstIndex,
          lastIndex + 1,
        )) {
          if (
            !state.drafts.some((draft) => draft.destination === item.address)
          ) {
            staged = stagePair(selectedSource, item.address) || staged;
          }
        }
        if (staged) takeStagedAutomatically(destination);
        return;
      }

      destinationSelectionAnchorRef.current = destination;
      if (gesture.toggle) {
        const existing = state.drafts.find(
          (draft) => draft.destination === destination,
        );
        if (existing !== undefined) {
          if (truthReady && !hasActiveTake)
            router.removeStagedMapping(existing.mappingId);
        } else if (stagePair(selectedSource, destination)) {
          takeStagedAutomatically(destination);
        }
        return;
      }

      routePair(selectedSource, destination);
    },
    [
      destinationModel.items,
      hasActiveTake,
      routePair,
      router,
      selectedSource,
      stagePair,
      state.drafts,
      takeStagedAutomatically,
      truthReady,
    ],
  );

  const confirmRouteReplacement = useCallback((): void => {
    if (
      pendingRouteReplacement === null ||
      selectedSource === null ||
      stageDisabled
    )
      return;
    router.stageMapping({
      source: selectedSource,
      destination: pendingRouteReplacement,
      levels: stagingLevels,
    });
    setPendingRouteReplacement(null);
    takeStagedAutomatically(pendingRouteReplacement);
  }, [
    pendingRouteReplacement,
    router,
    selectedSource,
    stageDisabled,
    stagingLevels,
    takeStagedAutomatically,
  ]);

  const requestSource = useCallback(
    (afterAddress: number | null): Promise<void> =>
      router.loadSourcePage({
        afterAddress,
        limit: ROUTER_PAGE_SIZE,
        search: sourceSearch,
      }),
    [router, sourceSearch],
  );
  const requestDestination = useCallback(
    (afterAddress: number | null): Promise<void> =>
      router.loadDestinationPage({
        afterAddress,
        limit: destinationPageSize,
        search: destinationSearch,
        source: destinationSourceFilter,
        levels: destinationQueryLevels,
      }),
    [
      destinationPageSize,
      destinationQueryLevels,
      destinationSearch,
      destinationSourceFilter,
      router,
    ],
  );
  const sourceLoader = useRouterPageLoader(
    sourceRequestIdentity,
    requestSource,
  );
  const destinationLoader = useRouterPageLoader(
    destinationRequestIdentity,
    requestDestination,
  );

  useFilteredDestinationReload(
    destinationSourceFilter !== null,
    state.version.generation,
    state.version.revision,
    destinationLoader.loadPage,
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

  const sheetColumns = useMemo(
    () => routesSheetColumns(state.levels, showsLevels),
    [showsLevels, state.levels],
  );
  const sheetEditable = state.transport === "connected" && truthReady;
  const unassignedRoutable =
    useContext(NoRouteLabelContext) === UNASSIGNED_LABEL;
  const [routeQueueRevision, setRouteQueueRevision] = useState(0);
  const routeQueueContext = useRef({ onRouteFailure, router, state });
  useLayoutEffect(() => {
    routeQueueContext.current = { onRouteFailure, router, state };
  });
  const [routeQueue] = useState(
    () =>
      new RouteSendQueue({
        send: async (pick) =>
          routeSendOutcome(
            pick,
            await routeQueueContext.current.router.sendRoute(pick),
          ),
        read: (destination, level) =>
          sourceAt(routeQueueContext.current.state, destination, level),
        confirmTimeoutMs: () =>
          Math.max(2000, routeQueueContext.current.state.requestTimeoutMs * 2),
        onChange: () => {
          setRouteQueueRevision((revision) => revision + 1);
        },
        onFailure: (message) => {
          routeQueueContext.current.onRouteFailure?.(message);
        },
      }),
  );
  useEffect(() => {
    routeQueue.observe();
  }, [routeQueue, state.destinations]);
  useEffect(() => {
    if (!sheetEditable)
      routeQueue.cancel(
        "Routes waiting to send were dropped because the router isn't ready.",
      );
  }, [routeQueue, sheetEditable]);
  useEffect(
    () => () => {
      routeQueue.cancel(
        "Routes waiting to send were dropped because the router restarted.",
      );
    },
    [routeQueue, state.version.generation],
  );
  const draftOverlays = useMemo(
    () => draftRouteOverlays(state.drafts),
    [state.drafts],
  );
  const sheetOverlay = useCallback(
    (destination: number, level: number) =>
      routeQueue.overlay(destination, level) ??
      draftOverlays.get(routeCellKey(destination, level)),
    // The queue is mutable; its revision says when its answers change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draftOverlays, routeQueue, routeQueueRevision],
  );
  const sheetLabels = useMemo(
    () => sourceLabelMap(state),
    // Only names matter here, so route changes must not rebuild this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.pages.sources, state.sources],
  );
  const editRoutesFromSheet = useCallback(
    (batch: RouteEditBatch): void => {
      if (automaticTake && batch.source !== "clear") {
        const pick = routePickFromEdit(batch, sheetColumns);
        if (pick === null) {
          onRouteFailure?.(
            "Paste and fill don't send routes. Type in a cell to pick a source.",
          );
          return;
        }
        // A later Take must not put back what this cell held before this route.
        router.changeStagedRoutes([
          { destination: pick.destination, levels: pick.levels, source: null },
        ]);
        routeQueue.enqueue(pick);
        return;
      }
      const changes = stagedChangesFromEdit(batch, sheetColumns, (source) =>
        sheetLabels.has(source),
      );
      const outcome =
        changes === null ? "invalid" : router.changeStagedRoutes(changes);
      const refusal = SHEET_STAGING_REFUSALS[outcome];
      if (refusal !== undefined) onRouteFailure?.(refusal);
    },
    [
      automaticTake,
      onRouteFailure,
      routeQueue,
      router,
      sheetColumns,
      sheetLabels,
    ],
  );
  const sheetChoices = useMemo(
    () =>
      sourceChoices(
        [...sheetLabels]
          .map(([address, label]) => ({ address, label }))
          .sort((left, right) => left.address - right.address),
      ),
    [sheetLabels],
  );
  const sheetRows = useMemo(
    () =>
      destinationModel.items.map(({ address, label }) => ({ address, label })),
    // Row identity comes from the loaded pages, not from each route change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.pages.destinations, destinationSearch, destinationSourceFilter],
  );
  const sheetSearch = normalizedSearch(sheetSearchInput);
  const sheetMatches = useMemo(
    () => routesSheetRowsMatching(sheetRows, sheetSearch),
    [sheetRows, sheetSearch],
  );

  // The sheet shows every destination and names every source, so load all pages.
  const loadSourcesForSheet =
    sheetActive &&
    !state.pageReloads.sources &&
    sourceModel.hasMore &&
    sourceLoader.phase === "idle" &&
    state.pages.sources.length < MAX_ROUTER_CACHED_PAGES_PER_RESOURCE;
  const loadDestinationsForSheet =
    sheetActive &&
    !state.pageReloads.destinations &&
    destinationModel.hasMore &&
    destinationLoader.phase === "idle" &&
    state.pages.destinations.length < MAX_ROUTER_CACHED_PAGES_PER_RESOURCE;
  const loadSourcePageForSheet = sourceLoader.loadPage;
  const nextSheetSourcePage = sourceModel.nextAfterAddress;
  const loadDestinationPageForSheet = destinationLoader.loadPage;
  const nextSheetDestinationPage = destinationModel.nextAfterAddress;
  useEffect(() => {
    if (loadSourcesForSheet)
      void loadSourcePageForSheet(nextSheetSourcePage).catch(() => undefined);
  }, [loadSourcePageForSheet, loadSourcesForSheet, nextSheetSourcePage]);
  useEffect(() => {
    if (loadDestinationsForSheet)
      void loadDestinationPageForSheet(nextSheetDestinationPage).catch(
        () => undefined,
      );
  }, [
    loadDestinationPageForSheet,
    loadDestinationsForSheet,
    nextSheetDestinationPage,
  ]);

  // On the sheet the cells show what is staged, so only trouble needs a card.
  const listedDrafts = sheetActive
    ? draftsNeedingAttention(state.drafts)
    : state.drafts;

  const sourceFocusAddress =
    focusedSource ??
    state.focusedSource ??
    selectedSource ??
    sourceModel.items[0]?.address ??
    null;
  const destinationFocusAddress =
    focusedDestination ??
    state.focusedDestination ??
    state.selection.destination ??
    destinationModel.items[0]?.address ??
    null;
  const sourceBusy = sourceLoader.phase === "loading";
  const destinationBusy = destinationLoader.phase === "loading";
  const sourceVirtualTotal = state.pageReloads.sources
    ? sourceModel.itemOffset + sourceModel.items.length
    : sourceModel.totalCount;
  const destinationVirtualTotal = state.pageReloads.destinations
    ? destinationModel.itemOffset + destinationModel.items.length
    : destinationModel.totalCount;

  return (
    <div
      className="router-workspace"
      onKeyDownCapture={(event) => {
        if (event.key !== "Escape") return;
        const target = event.target;
        if (
          target instanceof Element &&
          (target.closest('[role="alertdialog"]') !== null ||
            target.closest(".router-level-selector-panel") !== null ||
            target.closest('input[type="search"]') !== null)
        ) {
          return;
        }
        event.preventDefault();
        router.clearSelection();
        destinationSelectionAnchorRef.current = null;
        setPendingRouteReplacement(null);
        setReplaceSourceCandidate(null);
        setClearStagedOpen(false);
        setLevelSelectorOpen(false);
      }}
    >
      {sheetActive ? (
        <section
          className="router-pane router-sheet-pane"
          aria-label="Routes by destination and level"
        >
          <div className="router-pane-toolbar">
            <RouterSearchField
              label="Search destinations"
              placeholder="Search DST name or number"
              value={sheetSearchInput}
              onChange={setSheetSearchInput}
            />
          </div>
          <div className="router-list-frame">
            <RoutesSheet
              state={state}
              columns={sheetColumns}
              rows={sheetMatches}
              search={sheetSearch}
              labels={sheetLabels}
              choices={sheetChoices}
              editable={sheetEditable}
              unassignedRoutable={unassignedRoutable}
              overlay={sheetOverlay}
              overlayRevision={`${String(routeQueueRevision)}|${state.drafts
                .map(
                  ({ mappingId, status, levels }) =>
                    `${mappingId}:${status}:${levels.join("+")}`,
                )
                .join(",")}`}
              onEdit={editRoutesFromSheet}
              onError={(message) => {
                onRouteFailure?.(message);
              }}
            />
            <RouterListStatus
              busy={destinationBusy}
              // A match may still be on a page that hasn't loaded.
              hasPage={
                destinationModel.hasPage &&
                (sheetSearch === null || !destinationModel.hasMore)
              }
              itemCount={sheetMatches.length}
              label="destinations"
              phase={destinationLoader.phase}
              search={sheetSearch}
              totalCount={
                sheetSearch === null
                  ? destinationModel.totalCount
                  : sheetMatches.length
              }
              onRetry={() =>
                destinationLoader.loadPage(destinationLoader.failedAfterAddress)
              }
            />
          </div>
        </section>
      ) : (
        <>
          <section
            className="router-pane router-resource-pane router-source-pane"
            aria-labelledby="router-sources-title"
          >
            <RouterPaneHeading
              id="router-sources-title"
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
                activeAddress={sourceFocusAddress}
                ariaLabel="Sources"
                busy={sourceBusy}
                className="router-virtual-list"
                hasMore={!state.pageReloads.sources && sourceModel.hasMore}
                itemOffset={sourceModel.itemOffset}
                items={sourceModel.items}
                loadPage={sourceLoader.loadPage}
                nextAfterAddress={sourceModel.nextAfterAddress}
                onActiveAddressChange={setFocusedSource}
                onActivateAddress={activateSource}
                onToggleAddress={activateSource}
                overscan={ROUTER_LIST_OVERSCAN}
                pageIdentity={sourceListIdentity}
                renderRow={(source) => (
                  <SourceRow
                    currentForSelectedDestination={selectedDestinationSources.has(
                      source.address,
                    )}
                    destinations={
                      sourceRouteDestinations.get(source.address) ?? []
                    }
                    routeDelta={sourceRouteDeltas.get(source.address)}
                    selected={state.selection.source === source.address}
                    source={source}
                    stagedSource={state.drafts.some(
                      (draft) => draft.source === source.address,
                    )}
                  />
                )}
                rowHeight={ROUTER_SOURCE_ROW_HEIGHT}
                selectedAddress={state.selection.source}
                totalCount={sourceVirtualTotal}
              />
              <RouterListStatus
                busy={sourceBusy}
                hasPage={sourceModel.hasPage}
                itemCount={sourceModel.items.length}
                label="sources"
                phase={sourceLoader.phase}
                search={sourceSearch}
                totalCount={sourceModel.totalCount}
                onRetry={() =>
                  sourceLoader.loadPage(sourceLoader.failedAfterAddress)
                }
              />
            </div>
          </section>

          <section
            className="router-pane router-resource-pane router-destination-pane"
            aria-labelledby="router-destinations-title"
          >
            <RouterPaneHeading
              id="router-destinations-title"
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
              {showsLevels ? (
                <label className="router-view-level-filter">
                  <span>View routes</span>
                  <select
                    aria-label="View routing level"
                    value={viewLevel === null ? "all" : String(viewLevel)}
                    onChange={(event) => {
                      const nextValue = event.currentTarget.value;
                      setViewLevelSelection(
                        nextValue === "all" ? null : Number(nextValue),
                      );
                    }}
                  >
                    <option value="all">All levels</option>
                    {configuredLevels.map((level) => (
                      <option key={level} value={level}>
                        Level {level}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <label
                className="router-fed-filter"
                title={
                  selectedSource === null
                    ? "Select a source to filter by"
                    : "Show only destinations fed by the selected source"
                }
              >
                <input
                  type="checkbox"
                  aria-label="Fed by selected source"
                  checked={fedOnlyActive}
                  disabled={selectedSource === null || !truthReady}
                  onChange={(event) => {
                    setFedOnly(event.currentTarget.checked);
                  }}
                />
                <span className="router-toggle-track" aria-hidden="true">
                  <span />
                </span>
                <span>Fed only</span>
                <span className="router-visually-hidden">
                  Fed by selected source
                </span>
              </label>
            </div>
            <div className="router-list-frame">
              <VirtualRouterList
                activeAddress={destinationFocusAddress}
                ariaLabel="Destinations"
                busy={destinationBusy}
                className="router-virtual-list"
                hasMore={
                  !state.pageReloads.destinations && destinationModel.hasMore
                }
                itemOffset={destinationModel.itemOffset}
                items={destinationModel.items}
                isAddressChecked={(address) =>
                  state.drafts.some((draft) => draft.destination === address)
                }
                loadPage={destinationLoader.loadPage}
                nextAfterAddress={destinationModel.nextAfterAddress}
                onActiveAddressChange={setFocusedDestination}
                onActivateAddress={activateDestination}
                overscan={ROUTER_LIST_OVERSCAN}
                pageIdentity={destinationListIdentity}
                renderRow={(destination) => (
                  <DestinationRow
                    destination={destination}
                    lockOwner={
                      destinationLocks === undefined
                        ? undefined
                        : (destinationLocks.find(
                            (lock) => lock.destination === destination.address,
                          )?.owner ?? null)
                    }
                    draft={state.drafts.find(
                      (candidate) =>
                        candidate.destination === destination.address,
                    )}
                    selected={
                      state.selection.destination === destination.address
                    }
                    selectedSource={selectedSource}
                    showsLevels={showsLevels}
                    sourceLabels={sourceLabels}
                    stageDisabled={stageDisabled}
                    state={state}
                    visibleLevels={visibleLevels}
                  />
                )}
                rowHeight={ROUTER_DESTINATION_ROW_HEIGHT}
                selectedAddress={state.selection.destination}
                totalCount={destinationVirtualTotal}
                onToggleAddress={activateDestination}
              />
              <RouterListStatus
                busy={destinationBusy}
                hasPage={destinationModel.hasPage}
                itemCount={destinationModel.items.length}
                label="destinations"
                phase={destinationLoader.phase}
                search={destinationSearch}
                totalCount={destinationModel.totalCount}
                onRetry={() =>
                  destinationLoader.loadPage(
                    destinationLoader.failedAfterAddress,
                  )
                }
              />
            </div>
          </section>
        </>
      )}

      {sheetActive && listedDrafts.length === 0 ? null : (
        <RouteComposer
          drafts={listedDrafts}
          mutationsAvailable={truthReady}
          pendingRouteReplacement={truthReady ? pendingRouteReplacement : null}
          selectedLevels={stagingLevels}
          showsLevels={showsLevels}
          sourceLabels={sourceLabels}
          state={state}
          onCancelRouteReplacement={() => {
            setPendingRouteReplacement(null);
          }}
          onConfirmRouteReplacement={confirmRouteReplacement}
          onRequestRouteReplacement={(destination) => {
            if (truthReady) setPendingRouteReplacement(destination);
          }}
          onRebaseMapping={(mappingId) => {
            if (truthReady) router.rebaseMapping(mappingId);
          }}
          onRemoveMapping={(mappingId) => {
            router.removeStagedMapping(mappingId);
          }}
        />
      )}

      <RouterActionBar
        automaticTake={automaticTake}
        onAutomaticTakeChange={onAutomaticTakeChange}
        batchSource={sheetActive ? null : batchSource}
        clearStagedOpen={truthReady && clearStagedOpen}
        configuredLevels={configuredLevels}
        counts={counts}
        levelSelectorOpen={truthReady && levelSelectorOpen}
        replaceSourceCandidate={truthReady ? replaceSourceCandidate : null}
        router={router}
        selectedLevels={stagingLevels}
        showsLevels={sheetActive ? false : showsLevels}
        sourceLabels={sourceLabels}
        state={state}
        truthReady={truthReady}
        onClearStagedOpenChange={(open) => {
          setClearStagedOpen(truthReady && open);
        }}
        onLevelSelectorOpenChange={(open) => {
          setLevelSelectorOpen(truthReady && open);
        }}
        onReplaceSourceCandidateChange={(source) => {
          setReplaceSourceCandidate(truthReady ? source : null);
        }}
        onSelectedLevelsChange={(levels) => {
          if (truthReady) setStagingLevels(levels);
        }}
        onToggleLevel={(level, checked) => {
          if (truthReady) toggleStagingLevel(level, checked);
        }}
      />
    </div>
  );
}

export function RouterPaneHeading({
  id,
  label,
  loadedCount,
  side,
  totalCount,
}: {
  readonly id: string;
  readonly label: string;
  readonly loadedCount: number;
  readonly side: "destination" | "source";
  readonly totalCount: number;
}): React.JSX.Element {
  return (
    <div className="router-pane-heading" data-side={side}>
      <h3 id={id}>{label}</h3>
      <span
        className="router-pane-count"
        title={`${String(loadedCount)} loaded`}
      >
        {totalCount.toLocaleString("en-US")}
      </span>
    </div>
  );
}

export function RouterListStatus({
  busy,
  hasPage,
  itemCount,
  label,
  onRetry,
  phase,
  search,
  totalCount,
}: {
  readonly busy: boolean;
  readonly hasPage: boolean;
  readonly itemCount: number;
  readonly label: "sources" | "destinations";
  readonly onRetry: () => Promise<void>;
  readonly phase: RouterPageLoadPhase;
  readonly search: string | null;
  readonly totalCount: number;
}): React.JSX.Element | null {
  if (phase === "failed") {
    return (
      <div
        className="router-list-message"
        role="alert"
        data-state="failed"
        data-has-items={itemCount > 0 ? "true" : "false"}
      >
        <strong>Could not load {label}</strong>
        <span>The router is still connected.</span>
        <button
          className="router-control-button"
          data-hubble-button="other"
          type="button"
          onClick={() => {
            void onRetry().catch(() => undefined);
          }}
        >
          Try again
        </button>
      </div>
    );
  }
  if (busy && itemCount === 0) {
    return (
      <div className="router-list-message" role="status" data-state="loading">
        Loading {label}…
      </div>
    );
  }
  if (hasPage && totalCount === 0) {
    return (
      <div className="router-list-message" role="status" data-state="empty">
        {search === null
          ? `No ${label} reported.`
          : `No ${label} match this search.`}
      </div>
    );
  }
  return null;
}

export function RouterSearchField({
  label,
  onChange,
  placeholder,
  value,
}: {
  readonly label: string;
  readonly onChange: (value: string) => void;
  readonly placeholder: string;
  readonly value: string;
}): React.JSX.Element {
  return (
    <label className="router-search-field">
      <span className="router-visually-hidden">{label}</span>
      <Search aria-hidden="true" size={13} strokeWidth={1.8} />
      <input
        type="search"
        aria-label={label}
        maxLength={MAX_ROUTER_SEARCH_LENGTH}
        placeholder={placeholder}
        value={value}
        onChange={(event) => {
          onChange(sanitizeSearchInput(event.currentTarget.value));
        }}
      />
    </label>
  );
}

export function SourceRow({
  currentForSelectedDestination,
  destinations,
  routeDelta,
  selected,
  source,
  stagedLabel = "Draft source",
  stagedSource,
}: {
  readonly currentForSelectedDestination: boolean;
  readonly destinations: readonly RouterRouteDeltaEndpoint[];
  readonly routeDelta: SourceRouteDelta | undefined;
  readonly selected: boolean;
  readonly source: RouterSourceEntry;
  /** What the marker says when this source is staged; Salvos says "In salvo". */
  readonly stagedLabel?: string;
  readonly stagedSource: boolean;
}): React.JSX.Element {
  return (
    <div
      className="router-resource-row router-source-row"
      data-current={currentForSelectedDestination ? "true" : "false"}
      data-selected={selected ? "true" : "false"}
      data-staged={stagedSource ? "true" : "false"}
    >
      <span className="router-resource-copy">
        <span
          className="router-endpoint-kind"
          data-side="source"
          aria-hidden="true"
        >
          S
        </span>
        <strong>{source.label ?? `Source ${String(source.address)}`}</strong>
        <span className="router-address">
          <span aria-hidden="true">SRC</span> <span>{source.address}</span>
        </span>
      </span>
      <SourceDestinationTags
        destinations={destinations}
        routeDelta={routeDelta}
        sourceName={source.label ?? `Source ${String(source.address)}`}
      />
      <span className="router-source-meta">
        {selected ? (
          <span className="router-row-state">Selected source</span>
        ) : null}
        {currentForSelectedDestination ? (
          <span className="router-current-marker">
            Feeds selected destination
          </span>
        ) : null}
        {stagedSource ? (
          <span className="router-staged-marker">{stagedLabel}</span>
        ) : null}
      </span>
      {/* At the row's right edge, as on a destination, so the name does not move when it shows. */}
      {stagedSource ? (
        <span
          className="router-row-action-mark"
          aria-hidden="true"
          data-state="staged"
        >
          <Check size={12} strokeWidth={2.4} />
        </span>
      ) : null}
    </div>
  );
}

function SourceDestinationTags({
  destinations,
  routeDelta,
  sourceName,
}: {
  readonly destinations: readonly RouterRouteDeltaEndpoint[];
  readonly routeDelta: SourceRouteDelta | undefined;
  readonly sourceName: string;
}): React.JSX.Element {
  const additions = new Map(
    routeDelta?.additions.map((destination) => [
      destination.address,
      destination,
    ]),
  );
  const removals = new Map(
    routeDelta?.removals.map((destination) => [
      destination.address,
      destination,
    ]),
  );
  const current = destinations.filter(
    (destination) =>
      !additions.has(destination.address) && !removals.has(destination.address),
  );

  return (
    <span
      className="router-source-destinations"
      aria-label={`Destinations fed by ${sourceName}`}
    >
      {current.map((destination) => (
        <span
          key={`current-${String(destination.address)}`}
          className="router-destination-tag"
          title={`Feeds ${destination.name}`}
        >
          <span aria-hidden="true">D</span>
          {destination.name}
        </span>
      ))}
      {[...removals.values()].map((destination) => (
        <span
          key={`remove-${String(destination.address)}`}
          className="router-route-delta-pill"
          data-kind="remove"
          title={`Remove ${destination.name}`}
        >
          <Minus aria-hidden="true" size={9} strokeWidth={2.6} />
          {destination.name}
        </span>
      ))}
      {[...additions.values()].map((destination) => (
        <span
          key={`add-${String(destination.address)}`}
          className="router-route-delta-pill"
          data-kind="add"
          title={`Route ${destination.name}`}
        >
          <Plus aria-hidden="true" size={9} strokeWidth={2.6} />
          {destination.name}
        </span>
      ))}
    </span>
  );
}

export function DestinationRow({
  destination,
  lockOwner,
  draft,
  selected,
  selectedSource,
  showsLevels,
  sourceLabels,
  stageDisabled,
  stagedLabel,
  state,
  visibleLevels,
}: {
  /** What the marker says for a staged route; Salvos says "In salvo". */
  readonly stagedLabel?: string;
  readonly destination: RouterDestinationEntry;
  readonly lockOwner?: number | null | undefined;
  readonly draft: RouterDraftMapping | undefined;
  readonly selected: boolean;
  readonly selectedSource: number | null;
  readonly showsLevels: boolean;
  readonly sourceLabels: ReadonlyMap<number, string | null>;
  readonly stageDisabled: boolean;
  readonly state: RouterState;
  readonly visibleLevels: readonly number[];
}): React.JSX.Element {
  const destinationName =
    destination.label ?? `Destination ${String(destination.address)}`;
  const selectedSourceName =
    selectedSource === null
      ? "a selected source"
      : sourceDisplayName(sourceLabels, selectedSource);
  return (
    <div
      className="router-resource-row router-destination-row"
      data-selected={selected ? "true" : "false"}
      data-staged={draft === undefined ? "false" : "true"}
      data-testid={`stage-destination-${String(destination.address)}`}
    >
      <span className="router-visually-hidden">
        {draft === undefined
          ? "Not staged"
          : (stagedLabel ?? draftStatusLabel(draft.status))}
        .{" "}
        {stageDisabled
          ? `Routing ${destinationName} with ${selectedSourceName} is unavailable.`
          : `Activate to stage ${destinationName} with ${selectedSourceName}.`}
      </span>
      <span className="router-destination-meta">
        <DestinationSummary
          destination={destination}
          showsLevels={showsLevels}
          sourceLabels={sourceLabels}
          state={state}
          visibleLevels={visibleLevels}
        />
        {draft === undefined ? null : (
          <DestinationRouteDelta
            draft={draft}
            sourceLabels={sourceLabels}
            visibleLevels={visibleLevels}
          />
        )}
        {selected ? (
          <span className="router-row-state">Selected destination</span>
        ) : null}
        {draft === undefined ? null : (
          <span className="router-staged-marker">
            {stagedLabel ?? draftStatusLabel(draft.status)}
          </span>
        )}
      </span>
      <span className="router-resource-copy">
        <span
          className="router-endpoint-kind"
          data-side="destination"
          aria-hidden="true"
        >
          D
        </span>
        <strong>{destinationName}</strong>
        {/* A lock the router has not reported is not a state of this row: say nothing. */}
        {lockOwner === undefined || lockOwner === null ? null : (
          <span className="router-row-state">
            {lockOwner === 0
                ? "Unlocked"
                : lockOwner === 255
                  ? "Locked"
                  : `Owned · panel ${String(lockOwner - 1)}`}
          </span>
        )}
        <span className="router-address">
          <span aria-hidden="true">DST</span> <span>{destination.address}</span>
        </span>
      </span>
      {draft === undefined ? null : (
        <span
          className="router-row-action-mark"
          aria-hidden="true"
          data-state="staged"
        >
          <Check size={12} strokeWidth={2.4} />
        </span>
      )}
    </div>
  );
}

function DestinationRouteDelta({
  draft,
  sourceLabels,
  visibleLevels,
}: {
  readonly draft: RouterDraftMapping;
  readonly sourceLabels: ReadonlyMap<number, string | null>;
  readonly visibleLevels: readonly number[];
}): React.JSX.Element {
  const removedSources = [
    ...new Set(
      draft.expected
        .filter(({ level }) => visibleLevels.includes(level))
        .map(({ source }) => source),
    ),
  ].filter(
    (source): source is number => source !== null && source !== draft.source,
  );
  return (
    <span
      className="router-destination-delta"
      aria-label={`${removedSources
        .map((source) => `${sourceDisplayName(sourceLabels, source)} removed`)
        .join(
          ", ",
        )}${removedSources.length > 0 ? "; " : ""}${sourceDisplayName(sourceLabels, draft.source)} added`}
    >
      {removedSources.map((source) => (
        <span
          key={source}
          className="router-route-delta-pill"
          data-kind="remove"
          title={`Remove ${sourceDisplayName(sourceLabels, source)}`}
        >
          {sourceDisplayName(sourceLabels, source)}
          <Minus aria-hidden="true" size={9} strokeWidth={2.6} />
        </span>
      ))}
      <span className="router-delta-arrow" aria-hidden="true">
        →
      </span>
      <span
        className="router-route-delta-pill"
        data-kind="add"
        title={`Route ${sourceDisplayName(sourceLabels, draft.source)}`}
      >
        {sourceDisplayName(sourceLabels, draft.source)}
        <Plus aria-hidden="true" size={9} strokeWidth={2.6} />
      </span>
    </span>
  );
}

function DestinationSummary({
  destination,
  showsLevels,
  sourceLabels,
  state,
  visibleLevels,
}: {
  readonly destination: RouterDestinationEntry;
  readonly showsLevels: boolean;
  readonly sourceLabels: ReadonlyMap<number, string | null>;
  readonly state: RouterState;
  readonly visibleLevels: readonly number[];
}): React.JSX.Element {
  const truthReady = routeTruthIsReady(state);
  const noRouteLabel = useContext(NoRouteLabelContext);
  const summary = destinationSummaryForEntry(destination, visibleLevels);
  const routeTruthLabel = destinationRouteTruthLabel(
    destination,
    visibleLevels,
    sourceLabels,
    truthReady,
    showsLevels,
    noRouteLabel,
  );
  const staleQualifier = truthReady ? null : (
    <span aria-hidden="true" data-kind="status">
      Last observed
    </span>
  );
  switch (summary.kind) {
    case "uniform":
      return (
        <span
          className={`router-summary${truthReady ? "" : " router-summary-sources"}`}
          data-state={truthReady ? "uniform" : "stale"}
          title={routeTruthLabel}
        >
          <span className="router-visually-hidden">{routeTruthLabel}</span>
          <span
            aria-hidden="true"
            data-kind={truthReady ? undefined : "source"}
            data-state={truthReady ? "uniform" : undefined}
          >
            {sourceDisplayName(sourceLabels, summary.source)}
          </span>
          {staleQualifier}
        </span>
      );
    case "mixed":
      return (
        <span
          className="router-summary router-summary-sources"
          data-state={truthReady ? "mixed" : "stale"}
          title={routeTruthLabel}
        >
          <span className="router-visually-hidden">{routeTruthLabel}</span>
          {summary.sources.map((source) => (
            <span aria-hidden="true" data-kind="source" key={source}>
              {sourceDisplayName(sourceLabels, source)}
            </span>
          ))}
          {staleQualifier}
        </span>
      );
    case "partial":
      return (
        <span
          className="router-summary router-summary-sources"
          data-state={truthReady ? "partial" : "stale"}
          title={routeTruthLabel}
        >
          <span className="router-visually-hidden">{routeTruthLabel}</span>
          {summary.sources.map((source) => (
            <span aria-hidden="true" data-kind="source" key={source}>
              {sourceDisplayName(sourceLabels, source)}
            </span>
          ))}
          <span aria-hidden="true" data-kind="status">
            {showsLevels
              ? `Partial · ${String(summary.knownLevels)}/${String(summary.totalLevels)} levels`
              : "Partial route truth"}
          </span>
          {staleQualifier}
        </span>
      );
    case "unknown":
      return (
        <span
          className="router-summary"
          data-state={truthReady ? "unknown" : "stale"}
          title={routeTruthLabel}
        >
          {truthReady ? (
            noRouteLabel
          ) : (
            <>
              <span className="router-visually-hidden">{routeTruthLabel}</span>
              <span aria-hidden="true">Unknown · Last observed</span>
            </>
          )}
        </span>
      );
  }
}

function RouteComposer({
  drafts,
  mutationsAvailable,
  onCancelRouteReplacement,
  onConfirmRouteReplacement,
  onRebaseMapping,
  onRemoveMapping,
  onRequestRouteReplacement,
  pendingRouteReplacement,
  selectedLevels,
  showsLevels,
  sourceLabels,
  state,
}: {
  readonly drafts: readonly RouterDraftMapping[];
  readonly mutationsAvailable: boolean;
  readonly onCancelRouteReplacement: () => void;
  readonly onConfirmRouteReplacement: () => void;
  readonly onRebaseMapping: (mappingId: string) => void;
  readonly onRemoveMapping: (mappingId: string) => void;
  readonly onRequestRouteReplacement: (destination: number) => void;
  readonly pendingRouteReplacement: number | null;
  readonly selectedLevels: readonly number[];
  readonly showsLevels: boolean;
  readonly sourceLabels: ReadonlyMap<number, string | null>;
  readonly state: RouterState;
}): React.JSX.Element {
  const selectedDestinationAddress = state.selection.destination;
  const selectedSourceAddress = state.selection.source;
  const selectedDraft =
    selectedSourceAddress === null || selectedDestinationAddress === null
      ? undefined
      : state.drafts.find(
          (draft) =>
            draft.source === selectedSourceAddress &&
            draft.destination === selectedDestinationAddress,
        );
  const batchSource = stagedBatchSource(state.drafts);
  let patchGuidance = "Choose a source or destination to begin a route.";
  if (selectedSourceAddress !== null && selectedDestinationAddress === null) {
    patchGuidance = `${sourceDisplayName(sourceLabels, selectedSourceAddress)} selected. Choose one or more destinations.`;
  } else if (
    selectedSourceAddress === null &&
    selectedDestinationAddress !== null
  ) {
    patchGuidance = `${destinationDisplayName(state, selectedDestinationAddress)} selected. Choose a source.`;
  } else if (
    selectedSourceAddress !== null &&
    selectedDestinationAddress !== null
  ) {
    if (selectedDraft !== undefined) {
      const status =
        selectedDraft.status === "staged"
          ? "staged for review"
          : draftStatusLabel(selectedDraft.status).toLowerCase();
      patchGuidance = `${sourceDisplayName(sourceLabels, selectedDraft.source)} → ${destinationDisplayName(state, selectedDraft.destination)} ${status}.`;
    } else if (state.transport !== "connected") {
      patchGuidance =
        "Routes are current, but controls are reconnecting. Try again in a moment.";
    } else if (!routeTruthIsReady(state)) {
      patchGuidance =
        "Route truth is unavailable. Reconnect before staging this route.";
    } else if (selectedLevels.length === 0) {
      patchGuidance =
        "Choose at least one routing level before staging this route.";
    } else if (batchSource !== null && batchSource !== selectedSourceAddress) {
      patchGuidance = `Staged routes use ${sourceDisplayName(sourceLabels, batchSource)}. Replace the staged source or clear staged routes first.`;
    } else if (
      selectedLevels.some(
        (level) => sourceAt(state, selectedDestinationAddress, level) === null,
      )
    ) {
      patchGuidance = `Current truth for ${destinationDisplayName(state, selectedDestinationAddress)} is incomplete. Refresh it before staging.`;
    } else {
      patchGuidance = `${sourceDisplayName(sourceLabels, selectedSourceAddress)} and ${destinationDisplayName(state, selectedDestinationAddress)} selected. Choose another endpoint or retry.`;
    }
  }
  const expanded = drafts.length > 0;

  return (
    <section
      className="router-route-tray"
      aria-labelledby="router-route-composer-title"
      data-expanded={expanded ? "true" : "false"}
      data-revision={state.version.revision}
      tabIndex={0}
    >
      <div className="router-route-tray-bar">
        <h3 id="router-route-composer-title">Route activity</h3>
        <div className="router-route-activity-content">
          <div
            className={
              expanded ? "router-visually-hidden" : "router-patch-guidance"
            }
            role="status"
            aria-label="Router patch selection"
            aria-live="polite"
          >
            {patchGuidance}
          </div>
          {expanded ? (
            <StagedRouteList
              drafts={drafts}
              mutationsAvailable={mutationsAvailable}
              onCancelRouteReplacement={onCancelRouteReplacement}
              onConfirmRouteReplacement={onConfirmRouteReplacement}
              onRebaseMapping={onRebaseMapping}
              onRemoveMapping={onRemoveMapping}
              onRequestRouteReplacement={onRequestRouteReplacement}
              pendingRouteReplacement={pendingRouteReplacement}
              selectedLevels={selectedLevels}
              showsLevels={showsLevels}
              sourceLabels={sourceLabels}
              state={state}
            />
          ) : null}
        </div>
      </div>
    </section>
  );
}

function StagedRouteList({
  drafts,
  mutationsAvailable,
  onCancelRouteReplacement,
  onConfirmRouteReplacement,
  onRebaseMapping,
  onRemoveMapping,
  onRequestRouteReplacement,
  pendingRouteReplacement,
  selectedLevels,
  showsLevels,
  sourceLabels,
  state,
}: {
  readonly drafts: readonly RouterDraftMapping[];
  readonly mutationsAvailable: boolean;
  readonly onCancelRouteReplacement: () => void;
  readonly onConfirmRouteReplacement: () => void;
  readonly onRebaseMapping: (mappingId: string) => void;
  readonly onRemoveMapping: (mappingId: string) => void;
  readonly onRequestRouteReplacement: (destination: number) => void;
  readonly pendingRouteReplacement: number | null;
  readonly selectedLevels: readonly number[];
  readonly showsLevels: boolean;
  readonly sourceLabels: ReadonlyMap<number, string | null>;
  readonly state: RouterState;
}): React.JSX.Element | null {
  const noRouteLabel = useContext(NoRouteLabelContext);
  const sectionRef = useRef<HTMLElement | null>(null);
  const cardRefs = useRef(new Map<number, HTMLLIElement>());
  const focusAfterUpdateRef = useRef<number | null>(null);
  const inlineConfirmationRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(
    () => () => {
      if (focusAfterUpdateRef.current === null) return;
      focusAfterUpdateRef.current = null;
      document.querySelector<HTMLElement>(".router-action-bar")?.focus();
    },
    [],
  );

  useLayoutEffect(() => {
    if (pendingRouteReplacement !== null) {
      inlineConfirmationRef.current
        ?.querySelector<HTMLButtonElement>("button")
        ?.focus();
    }
  }, [pendingRouteReplacement]);

  useLayoutEffect(() => {
    const destination = focusAfterUpdateRef.current;
    if (destination === null) return;
    focusAfterUpdateRef.current = null;
    const card = cardRefs.current.get(destination);
    if (card !== undefined) card.focus();
    else if (sectionRef.current !== null) sectionRef.current.focus();
    else document.querySelector<HTMLElement>(".router-action-bar")?.focus();
  }, [pendingRouteReplacement, state.drafts]);

  if (drafts.length === 0) return null;
  return (
    <section
      className="router-staged-section"
      aria-labelledby="router-staged-title"
      ref={sectionRef}
      tabIndex={-1}
    >
      <h4 id="router-staged-title" className="router-visually-hidden">
        Staged routes
      </h4>
      <ul className="router-staged-list" aria-label="Staged routes">
        {drafts.map((draft) => {
          const sourceName = sourceDisplayName(sourceLabels, draft.source);
          const destinationName = destinationDisplayName(
            state,
            draft.destination,
          );
          const baseline = routeSourceSummary(
            draft.expected.map(({ source }) => source),
            sourceLabels,
            noRouteLabel,
          );
          const current = routeSourceSummary(
            draft.levels.map((level) =>
              sourceAt(state, draft.destination, level),
            ),
            sourceLabels,
            noRouteLabel,
          );
          const activityLabel = draftActivityLabel(draft);
          const targetDetails = draft.targets.map((target) => {
            const currentSource = sourceAt(
              state,
              draft.destination,
              target.level,
            );
            const currentLabel =
              currentSource === null
                ? noRouteLabel
                : `${sourceDisplayName(sourceLabels, currentSource)} · ${String(currentSource)}`;
            const expectedLabel =
              target.expectedSource === null
                ? noRouteLabel
                : `${sourceDisplayName(sourceLabels, target.expectedSource)} · ${String(target.expectedSource)}`;
            const targetStatus = `${draftStatusLabel(target.status)}, expected ${expectedLabel}, current ${currentLabel}, router answer ${dispatchOutcomeLabel(target.dispatchOutcome)}`;
            return showsLevels
              ? `Level ${String(target.level)}, ${targetStatus}`
              : targetStatus;
          });
          const ticketDescription = [
            `${sourceName}, source ${String(draft.source)} to ${destinationName}, destination ${String(draft.destination)}`,
            ...(showsLevels ? [formatLevelRanges(draft.levels)] : []),
            activityLabel,
            ...targetDetails,
            ...(draft.dispatchDiagnostics.length === 0
              ? []
              : [
                  `Router answer: ${draft.dispatchDiagnostics
                    .map(dispatchOutcomeLabel)
                    .join(", ")}`,
                ]),
          ].join("; ");
          const failureReason = draftFailureReason(draft);
          const replacementOpen = pendingRouteReplacement === draft.destination;
          const canRestage =
            showsLevels &&
            state.selection.source === draft.source &&
            selectedLevels.length > 0 &&
            draft.status !== "submitting" &&
            draft.status !== "pending";
          return (
            <li
              key={draft.mappingId}
              className="router-staged-card"
              data-state={draft.status}
              aria-label={ticketDescription}
              ref={(element) => {
                if (element === null)
                  cardRefs.current.delete(draft.destination);
                else cardRefs.current.set(draft.destination, element);
              }}
              tabIndex={-1}
              title={ticketDescription}
            >
              <div className="router-staged-signal" aria-hidden="true">
                <span className="router-staged-endpoint" data-side="source">
                  <strong>{sourceName}</strong>
                  <span className="router-address">SRC {draft.source}</span>
                </span>
                <span className="router-staged-arrow">→</span>
                <span
                  className="router-staged-endpoint"
                  data-side="destination"
                >
                  <strong>{destinationName}</strong>

                  <span className="router-address">
                    DST {draft.destination}
                  </span>
                </span>
              </div>
              {showsLevels ? (
                <span className="router-level-range">
                  {formatLevelRanges(draft.levels)}
                </span>
              ) : null}
              <span className="router-draft-status">
                {activityLabel}
                {failureReason === null ? null : `: ${failureReason}`}
              </span>
              {draft.status === "conflict" ? (
                <p className="router-conflict-summary">
                  <span>
                    Expected <strong>{baseline}</strong>
                  </span>
                  <span>
                    Now <strong>{current}</strong>
                  </span>
                </p>
              ) : null}
              <div className="router-staged-card-actions">
                {canRestage ? (
                  <button
                    className="router-link-button"
                    type="button"
                    disabled={!mutationsAvailable}
                    onClick={() => {
                      onRequestRouteReplacement(draft.destination);
                    }}
                    aria-label={`Restage ${destinationName} with selected levels`}
                  >
                    Update levels
                  </button>
                ) : null}
                {draft.status === "conflict" ? (
                  <button
                    className="router-link-button"
                    type="button"
                    disabled={!mutationsAvailable}
                    onClick={() => {
                      focusAfterUpdateRef.current = draft.destination;
                      onRebaseMapping(draft.mappingId);
                    }}
                  >
                    Use current as baseline
                  </button>
                ) : null}
                {draft.status === "failed" || draft.status === "unconfirmed" ? (
                  <button
                    className="router-link-button"
                    type="button"
                    disabled={!mutationsAvailable}
                    title={
                      mutationsAvailable
                        ? "Stage this route again, ready for Take"
                        : "Not available until the router is connected"
                    }
                    aria-label={`Try ${destinationName} route again`}
                    onClick={() => {
                      focusAfterUpdateRef.current = draft.destination;
                      onRebaseMapping(draft.mappingId);
                    }}
                  >
                    Try again
                  </button>
                ) : null}
                {draft.status !== "submitting" && draft.status !== "pending" ? (
                  <button
                    className="router-icon-button"
                    type="button"
                    aria-label={`Remove staged ${destinationName} route`}
                    title={`Remove staged ${destinationName} route`}
                    onClick={() => {
                      focusAfterUpdateRef.current = draft.destination;
                      onRemoveMapping(draft.mappingId);
                    }}
                  >
                    <Trash2 aria-hidden="true" size={12} />
                  </button>
                ) : null}
              </div>
              {replacementOpen ? (
                <div
                  className="router-inline-confirmation"
                  role="alertdialog"
                  aria-label={`Replace staged ${destinationName} route`}
                  aria-describedby={`router-replace-route-${draft.mappingId}`}
                  ref={inlineConfirmationRef}
                  tabIndex={-1}
                  onKeyDown={(event) => {
                    if (event.key !== "Escape") return;
                    event.preventDefault();
                    event.stopPropagation();
                    focusAfterUpdateRef.current = draft.destination;
                    onCancelRouteReplacement();
                  }}
                >
                  <span id={`router-replace-route-${draft.mappingId}`}>
                    {showsLevels
                      ? `Replace ${formatLevelRanges(draft.levels)} with ${formatLevelRanges(selectedLevels)}?`
                      : "Replace this staged route?"}
                  </span>
                  <div>
                    <button
                      type="button"
                      onClick={() => {
                        focusAfterUpdateRef.current = draft.destination;
                        onCancelRouteReplacement();
                      }}
                    >
                      Keep route
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        focusAfterUpdateRef.current = draft.destination;
                        onConfirmRouteReplacement();
                      }}
                    >
                      Replace route
                    </button>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** "Route: All levels": which levels a pick routes. Patch and Salvos share it. */
export function RouterLevelSelector({
  configuredLevels,
  disabled,
  label = "Route",
  onOpenChange,
  onSelectedLevelsChange,
  onToggleLevel,
  open,
  selectedLevels,
}: {
  readonly configuredLevels: readonly number[];
  readonly disabled: boolean;
  readonly label?: string;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSelectedLevelsChange: (levels: readonly number[]) => void;
  readonly onToggleLevel: (level: number, checked: boolean) => void;
  readonly open: boolean;
  readonly selectedLevels: readonly number[];
}): React.JSX.Element {
  const levelSelectorButtonRef = useRef<HTMLButtonElement | null>(null);
  const allLevelsCheckboxRef = useRef<HTMLInputElement | null>(null);
  const levelSelectorOpen = open;
  const onLevelSelectorOpenChange = onOpenChange;
  useLayoutEffect(() => {
    if (allLevelsCheckboxRef.current !== null) {
      allLevelsCheckboxRef.current.indeterminate =
        selectedLevels.length > 0 &&
        selectedLevels.length < configuredLevels.length;
    }
  }, [configuredLevels.length, selectedLevels]);
  const allLevelsSelected = numberArraysEqual(configuredLevels, selectedLevels);
  const levelScopeLabel = allLevelsSelected
    ? "All levels"
    : formatLevelRanges(selectedLevels);
  return (
    <div className="router-level-selector">
            <button
              className="router-control-button"
              data-hubble-button="quiet"
              type="button"
              ref={levelSelectorButtonRef}
              disabled={disabled}
              aria-expanded={levelSelectorOpen}
              aria-controls="router-level-selector-panel"
              onClick={() => {
                onLevelSelectorOpenChange(!levelSelectorOpen);
              }}
            >
              {label}: {levelScopeLabel}
            </button>
            {levelSelectorOpen ? (
              <fieldset
                id="router-level-selector-panel"
                className="router-level-selector-panel"
                onKeyDown={(event) => {
                  if (event.key !== "Escape") return;
                  event.preventDefault();
                  event.stopPropagation();
                  onLevelSelectorOpenChange(false);
                  queueMicrotask(() => {
                    levelSelectorButtonRef.current?.focus();
                  });
                }}
              >
                <legend>Routing levels</legend>
                <label className="router-level-all">
                  <input
                    type="checkbox"
                    ref={allLevelsCheckboxRef}
                    checked={allLevelsSelected}
                    onChange={(event) => {
                      onSelectedLevelsChange(
                        event.currentTarget.checked ? configuredLevels : [],
                      );
                    }}
                  />
                  All levels
                </label>
                <div className="router-level-options">
                  {configuredLevels.map((level) => (
                    <label key={level}>
                      <input
                        type="checkbox"
                        checked={selectedLevels.includes(level)}
                        onChange={(event) => {
                          onToggleLevel(level, event.currentTarget.checked);
                        }}
                      />
                      Level {level}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}
          </div>
  );
}

function RouterActionBar({
  automaticTake,
  onAutomaticTakeChange,
  batchSource,
  clearStagedOpen,
  configuredLevels,
  counts,
  levelSelectorOpen,
  onClearStagedOpenChange,
  onLevelSelectorOpenChange,
  onReplaceSourceCandidateChange,
  onSelectedLevelsChange,
  onToggleLevel,
  replaceSourceCandidate,
  router,
  selectedLevels,
  showsLevels,
  sourceLabels,
  state,
  truthReady,
}: {
  readonly automaticTake: boolean;
  readonly onAutomaticTakeChange: ((enabled: boolean) => void) | undefined;
  readonly batchSource: number | null;
  readonly clearStagedOpen: boolean;
  readonly configuredLevels: readonly number[];
  readonly counts: ReturnType<typeof draftCounts>;
  readonly levelSelectorOpen: boolean;
  readonly onClearStagedOpenChange: (open: boolean) => void;
  readonly onLevelSelectorOpenChange: (open: boolean) => void;
  readonly onReplaceSourceCandidateChange: (source: number | null) => void;
  readonly onSelectedLevelsChange: (levels: readonly number[]) => void;
  readonly onToggleLevel: (level: number, checked: boolean) => void;
  readonly replaceSourceCandidate: number | null;
  readonly router: RouterConnection;
  readonly selectedLevels: readonly number[];
  readonly showsLevels: boolean;
  readonly sourceLabels: ReadonlyMap<number, string | null>;
  readonly state: RouterState;
  readonly truthReady: boolean;
}): React.JSX.Element {
  const actionBarRef = useRef<HTMLElement | null>(null);
  const clearStagedButtonRef = useRef<HTMLButtonElement | null>(null);
  const replaceSourceButtonRef = useRef<HTMLButtonElement | null>(null);
  const clearDialogRef = useRef<HTMLDivElement | null>(null);
  const replaceDialogRef = useRef<HTMLDivElement | null>(null);
  const previousClearOpenRef = useRef(false);
  const previousReplaceOpenRef = useRef(false);
  const focusAfterMutationRef = useRef(false);
  const replaceSourceOpen = replaceSourceCandidate !== null;

  useLayoutEffect(() => {
    const previouslyOpen = previousClearOpenRef.current;
    previousClearOpenRef.current = clearStagedOpen;
    if (clearStagedOpen && !previouslyOpen) {
      clearDialogRef.current
        ?.querySelector<HTMLButtonElement>("button")
        ?.focus();
    } else if (!clearStagedOpen && previouslyOpen) {
      const trigger = clearStagedButtonRef.current;
      if (trigger !== null && !trigger.disabled) trigger.focus();
      else actionBarRef.current?.focus();
    }
  }, [clearStagedOpen]);

  useLayoutEffect(() => {
    const previouslyOpen = previousReplaceOpenRef.current;
    previousReplaceOpenRef.current = replaceSourceOpen;
    if (replaceSourceOpen && !previouslyOpen) {
      replaceDialogRef.current
        ?.querySelector<HTMLButtonElement>("button")
        ?.focus();
    } else if (!replaceSourceOpen && previouslyOpen) {
      const trigger = replaceSourceButtonRef.current;
      if (trigger !== null && !trigger.disabled) trigger.focus();
      else actionBarRef.current?.focus();
    }
  }, [replaceSourceOpen]);

  useLayoutEffect(() => {
    if (!focusAfterMutationRef.current) return;
    focusAfterMutationRef.current = false;
    actionBarRef.current?.focus();
  }, [state.drafts, state.selection]);

  const selectedSource = state.selection.source;
  const sourceReplacementAvailable =
    batchSource !== null &&
    selectedSource !== null &&
    batchSource !== selectedSource;
  // Only a route on its way to the router is worth a question: a failed card is cleared like a staged one.
  const clearNeedsConfirmation = state.drafts.some(
    ({ status }) => status === "submitting" || status === "pending",
  );
  const taking = state.drafts.some(
    ({ status }) => status === "submitting" || status === "pending",
  );
  const takeReady = canTake(state);
  const hasCriticalDraft = state.drafts.some(
    ({ status }) => status === "failed" || status === "conflict",
  );
  const unavailableReason = takeReady ? null : takeUnavailableReason(state);
  const countLabel = stagedCountLabel(counts.mappings);
  const takeLabel = `${taking ? "Sending" : "Take"} ${String(counts.mappings)} ${counts.mappings === 1 ? "route" : "routes"}`;
  const selectedSourceName =
    selectedSource === null
      ? null
      : sourceDisplayName(sourceLabels, selectedSource);
  const replacementSourceName =
    replaceSourceCandidate === null
      ? null
      : sourceDisplayName(sourceLabels, replaceSourceCandidate);

  return (
    <footer
      className="router-action-bar"
      aria-label="Router staging controls"
      ref={actionBarRef}
      tabIndex={-1}
    >
      <div className="router-action-primary">
        <button
          className="router-control-button"
          data-hubble-button="quiet"
          type="button"
          title={
            state.selection.source === null &&
            state.selection.destination === null
              ? "Nothing is selected"
              : undefined
          }
          disabled={
            state.selection.source === null &&
            state.selection.destination === null
          }
          onClick={() => {
            focusAfterMutationRef.current = true;
            router.clearSelection();
          }}
        >
          Clear selection
        </button>
        <button
          className="router-control-button"
          type="button"
          data-hubble-button="quiet"
          ref={clearStagedButtonRef}
          title={state.drafts.length === 0 ? "No routes are staged" : undefined}
          disabled={!truthReady || state.drafts.length === 0}
          onClick={() => {
            onReplaceSourceCandidateChange(null);
            if (clearNeedsConfirmation) onClearStagedOpenChange(true);
            else {
              focusAfterMutationRef.current = true;
              router.clearStaged();
            }
          }}
        >
          Clear staged
        </button>
        {showsLevels ? (
          <RouterLevelSelector
            configuredLevels={configuredLevels}
            disabled={!truthReady}
            open={levelSelectorOpen}
            selectedLevels={selectedLevels}
            onOpenChange={onLevelSelectorOpenChange}
            onSelectedLevelsChange={onSelectedLevelsChange}
            onToggleLevel={onToggleLevel}
          />
        ) : null}
      </div>

      <div className="router-batch-summary">
        {sourceReplacementAvailable && selectedSourceName !== null ? (
          <button
            className="router-link-button"
            type="button"
            disabled={
              !truthReady ||
              state.drafts.some((draft) =>
                draft.targets.some(
                  ({ status }) =>
                    status === "submitting" || status === "pending",
                ),
              )
            }
            onClick={() => {
              onClearStagedOpenChange(false);
              onReplaceSourceCandidateChange(selectedSource);
            }}
            ref={replaceSourceButtonRef}
          >
            Replace staged source with {selectedSourceName}
          </button>
        ) : null}
      </div>

      <div className="router-take-summary">
        <span className="router-count-summary">{countLabel}</span>
        {unavailableReason === null || state.drafts.length === 0 ? null : (
          <span className="router-take-reason">{unavailableReason}</span>
        )}
      </div>
      <div className="router-take-controls">
        {onAutomaticTakeChange === undefined ? null : (
          <div
            className="router-automatic-take"
            title="Route each Router page selection at once instead of staging it for Take. Button Matrix buttons keep their own setting."
          >
            <span aria-hidden="true">Automatic Take</span>
            <SettingSwitch
              label="Router page Automatic Take"
              checked={automaticTake}
              onChange={onAutomaticTakeChange}
            />
          </div>
        )}
        <button
          className="router-take-button"
          data-hubble-button="main"
          type="button"
          // Sending is busy, not unavailable: the button keeps its look and says the verb.
          aria-busy={taking}
          title={
            takeReady || taking
              ? undefined
              : state.drafts.length === 0
                ? "No routes are staged"
                : (unavailableReason ?? undefined)
          }
          disabled={!takeReady && !taking}
          onClick={() => {
            if (taking) return;
            focusAfterMutationRef.current = true;
            void router.submitTake();
          }}
        >
          {takeLabel}
        </button>
      </div>

      <div className="router-visually-hidden" role="status" aria-live="polite">
        {hasCriticalDraft
          ? ""
          : `Router staging update: ${draftStatusAnnouncement(state.drafts)}`}
      </div>
      {hasCriticalDraft ? (
        <div
          className="router-visually-hidden"
          role="alert"
          aria-live="assertive"
        >
          {draftStatusAnnouncement(state.drafts)}
        </div>
      ) : null}

      {replaceSourceOpen || clearStagedOpen ? (
        <div className="router-confirmation-scrim" aria-hidden="true" />
      ) : null}

      {replaceSourceOpen && replacementSourceName !== null ? (
        <div
          className="router-action-confirmation"
          role="alertdialog"
          aria-labelledby="router-replace-source-title"
          aria-describedby="router-replace-source-description"
          aria-modal="true"
          ref={replaceDialogRef}
          tabIndex={-1}
          onKeyDown={(event) => {
            handleConfirmationDialogKeyDown(event, () => {
              onReplaceSourceCandidateChange(null);
            });
          }}
        >
          <strong id="router-replace-source-title">
            Replace staged source
          </strong>
          <span id="router-replace-source-description">
            {counts.mappings} {counts.mappings === 1 ? "route" : "routes"} will
            use {replacementSourceName}.
          </span>
          <div>
            <button
              type="button"
              onClick={() => {
                onReplaceSourceCandidateChange(null);
              }}
            >
              Keep source
            </button>
            <button
              type="button"
              onClick={() => {
                onReplaceSourceCandidateChange(null);
                router.replaceStagedSource(replaceSourceCandidate);
              }}
            >
              Replace source
            </button>
          </div>
        </div>
      ) : null}

      {clearStagedOpen ? (
        <div
          className="router-action-confirmation"
          role="alertdialog"
          aria-labelledby="router-clear-staged-title"
          aria-describedby="router-clear-staged-description"
          aria-modal="true"
          ref={clearDialogRef}
          tabIndex={-1}
          onKeyDown={(event) => {
            handleConfirmationDialogKeyDown(event, () => {
              onClearStagedOpenChange(false);
            });
          }}
        >
          <strong id="router-clear-staged-title">Clear staged routes</strong>
          <span id="router-clear-staged-description">
            Clear {pendingDraftLabel(state.drafts)}? Dispatch results will
            remain in the status log.
          </span>
          <div>
            <button
              type="button"
              onClick={() => {
                onClearStagedOpenChange(false);
              }}
            >
              Keep staged
            </button>
            <button
              type="button"
              onClick={() => {
                onClearStagedOpenChange(false);
                router.clearStaged();
              }}
            >
              Clear staged
            </button>
          </div>
        </div>
      ) : null}
    </footer>
  );
}

/** Says the router on this page is the stand-in that runs inside Hubble. */
function RouterSimulatedBadge(): React.JSX.Element {
  return (
    <span
      className="router-simulated-badge"
      title="A stand-in router inside Hubble. Nothing goes on the network."
    >
      <span className="router-simulated-mark" aria-hidden="true" />
      <span>Simulated</span>
    </span>
  );
}

function RouterPhaseStatus({
  state,
  status,
}: {
  readonly state: RouterState | null;
  readonly status: RouterConnection["status"];
}): React.JSX.Element {
  const presentation = routerPhasePresentation(state, status);
  return (
    <output
      className="router-phase-status"
      aria-label="Router status"
      data-state={presentation.state}
      title={presentation.title}
    >
      <span className="router-status-mark" aria-hidden="true" />
      <span>{presentation.label}</span>
    </output>
  );
}

function routerPhasePresentation(
  state: RouterState | null,
  status: RouterConnection["status"],
): {
  readonly label: string;
  readonly state: string;
  /** The router's revision counter: for support, so in the tooltip and not the words. */
  readonly title?: string;
} {
  const revision =
    state === null ? "" : `Revision ${String(state.version.revision)}`;
  if (status === "inactive") return { label: "Inactive", state: "inactive" };
  if (status === "connecting")
    return { label: "Connecting", state: "loading" };
  if (status === "failed") return { label: "Not connected", state: "failed" };
  if (state === null) return { label: "Loading routes", state: "loading" };
  if (connectionPresentationStatus(state.transport) === "reconnecting") {
    if (state.sync === "ready" && !state.resyncRequired) {
      return {
        label: "Reconnecting · routes are current",
        state: "warning",
      };
    }
    return {
      label: "Reconnecting · routes may be out of date",
      state: "reconnecting",
    };
  }
  if (state.resyncRequired || state.sync === "synchronizing") {
    return { label: "Loading routes", state: "loading" };
  }
  if (state.sync === "degraded") {
    return {
      label: "Some routes may be wrong",
      title: revision,
      state: "failed",
    };
  }
  if (state.sync === "stale") {
    return {
      label: "Out of date",
      title: revision,
      state: "stale",
    };
  }
  const labelHealth =
    state.labels === "ready" ? "" : " · names may be out of date";
  return {
    label: `Connected${labelHealth}`,
    title: revision,
    state: state.labels === "ready" ? "ready" : "warning",
  };
}

export function sourceListModel(
  state: RouterState,
  search: string | null,
): RouterListModel<RouterSourceEntry> {
  const pages = contiguousPageWindow(
    state.pages.sources.filter(
      ({ query, page }) =>
        query.resource === "sources" &&
        page.resource === "sources" &&
        query.search === search,
    ),
  );
  const rows = new Map<number, RouterSourceEntry>();
  for (const { page } of pages) {
    if (page.resource !== "sources") continue;
    for (const entry of page.entries)
      rows.set(entry.address, state.sources.get(entry.address) ?? entry);
  }
  return {
    items: [...rows.values()],
    totalCount: pages[0]?.page.totalCount ?? state.knownSourceCount,
    hasPage: pages.length > 0,
    hasMore:
      pages.length === 0
        ? state.knownSourceCount > 0
        : pages.at(-1)?.page.nextAfterAddress !== null,
    itemOffset: pages[0]?.offset ?? 0,
    nextAfterAddress: pages.at(-1)?.page.nextAfterAddress ?? null,
  };
}

export function destinationListModel(
  state: RouterState,
  search: string | null,
  source: number | null,
  levels: readonly number[],
): RouterListModel<RouterDestinationEntry> {
  const filteredLevels = levels.length === 0 ? null : new Set(levels);
  const pages = contiguousPageWindow(
    state.pages.destinations.filter(
      ({ query, page }) =>
        query.resource === "destinations" &&
        page.resource === "destinations" &&
        query.search === search &&
        query.source === source &&
        numberArraysEqual(query.levels, levels),
    ),
  );
  const rows = new Map<number, RouterDestinationEntry>();
  for (const { page } of pages) {
    if (page.resource !== "destinations") continue;
    for (const entry of page.entries) {
      if (
        source !== null &&
        !destinationStillMatchesSourceFilter(
          state,
          entry,
          source,
          filteredLevels,
        )
      ) {
        continue;
      }
      rows.set(entry.address, state.destinations.get(entry.address) ?? entry);
    }
  }
  return {
    items: [...rows.values()],
    totalCount: pages[0]?.page.totalCount ?? state.knownDestinationCount,
    hasPage: pages.length > 0,
    hasMore:
      pages.length === 0
        ? state.knownDestinationCount > 0
        : pages.at(-1)?.page.nextAfterAddress !== null,
    itemOffset: pages[0]?.offset ?? 0,
    nextAfterAddress: pages.at(-1)?.page.nextAfterAddress ?? null,
  };
}

function destinationStillMatchesSourceFilter(
  state: RouterState,
  loaded: RouterDestinationEntry,
  source: number,
  levels: ReadonlySet<number> | null,
): boolean {
  const live = state.destinations.get(loaded.address);
  if (live === undefined) return true;
  const levelMatches = (level: number): boolean =>
    levels === null || levels.has(level);
  if (
    live.routes.some(
      (route) => levelMatches(route.level) && route.source === source,
    )
  ) {
    return true;
  }

  const previouslyMatchingLevels = loaded.routes
    .filter((route) => levelMatches(route.level) && route.source === source)
    .map(({ level }) => level);
  return previouslyMatchingLevels.some(
    (level) => live.routes.get(level) === undefined,
  );
}

function contiguousPageWindow(
  pages: readonly RouterLoadedPage[],
): readonly RouterLoadedPage[] {
  if (pages.length < 2) return pages;
  const ordered = [...pages].sort((left, right) => left.offset - right.offset);
  const contiguous: RouterLoadedPage[] = [ordered.at(-1) as RouterLoadedPage];
  for (let index = ordered.length - 2; index >= 0; index -= 1) {
    const page = ordered[index];
    const next = contiguous[0];
    if (
      page === undefined ||
      next === undefined ||
      page.offset + page.page.entries.length !== next.offset
    ) {
      break;
    }
    contiguous.unshift(page);
  }
  return contiguous;
}

export function destinationForAddress(
  state: RouterState,
  address: number,
): RouterDestinationEntry | undefined {
  const live = state.destinations.get(address);
  if (live !== undefined) return live;
  for (
    let index = state.pages.destinations.length - 1;
    index >= 0;
    index -= 1
  ) {
    const page = state.pages.destinations[index]?.page;
    if (page?.resource !== "destinations") continue;
    const entry = page.entries.find(
      (candidate) => candidate.address === address,
    );
    if (entry !== undefined) return entry;
  }
  return undefined;
}

export function sourceLabelMap(
  state: RouterState,
): ReadonlyMap<number, string | null> {
  const labels = new Map<number, string | null>();
  for (const { page } of state.pages.sources) {
    if (page.resource !== "sources") continue;
    for (const entry of page.entries) labels.set(entry.address, entry.label);
  }
  for (const [address, source] of state.sources)
    labels.set(address, source.label);
  return labels;
}

export function sourceRouteDeltaMap(
  state: RouterState,
  visibleLevels: readonly number[],
): ReadonlyMap<number, SourceRouteDelta> {
  const additions = new Map<number, Map<number, RouterRouteDeltaEndpoint>>();
  const removals = new Map<number, Map<number, RouterRouteDeltaEndpoint>>();

  const addDelta = (
    collection: Map<number, Map<number, RouterRouteDeltaEndpoint>>,
    source: number,
    destination: number,
  ): void => {
    const destinations =
      collection.get(source) ?? new Map<number, RouterRouteDeltaEndpoint>();
    destinations.set(destination, {
      address: destination,
      name: destinationDisplayName(state, destination),
    });
    collection.set(source, destinations);
  };

  for (const draft of state.drafts) {
    if (draft.levels.some((level) => visibleLevels.includes(level))) {
      addDelta(additions, draft.source, draft.destination);
    }
    for (const { level, source } of draft.expected) {
      if (!visibleLevels.includes(level)) continue;
      if (source !== null && source !== draft.source)
        addDelta(removals, source, draft.destination);
    }
  }

  const deltas = new Map<number, SourceRouteDelta>();
  for (const source of new Set([...additions.keys(), ...removals.keys()])) {
    const byAddress = (
      values: Map<number, RouterRouteDeltaEndpoint> | undefined,
    ): readonly RouterRouteDeltaEndpoint[] =>
      [...(values?.values() ?? [])].sort(
        (left, right) => left.address - right.address,
      );
    deltas.set(source, {
      additions: byAddress(additions.get(source)),
      removals: byAddress(removals.get(source)),
    });
  }
  return deltas;
}

export function sourceRouteDestinationMap(
  state: RouterState,
  visibleLevels: readonly number[],
): ReadonlyMap<number, readonly RouterRouteDeltaEndpoint[]> {
  const destinationsBySource = new Map<
    number,
    readonly RouterRouteDeltaEndpoint[]
  >();
  for (const [source, routesByLevel] of state.reverseRoutes) {
    const destinations = new Set<number>();
    for (const level of visibleLevels) {
      for (const destination of routesByLevel.get(level) ?? [])
        destinations.add(destination);
    }
    destinationsBySource.set(
      source,
      [...destinations]
        .sort((left, right) => left - right)
        .map((address) => ({
          address,
          name: destinationDisplayName(state, address),
        })),
    );
  }
  return destinationsBySource;
}

function destinationSummaryForEntry(
  destination: RouterDestinationEntry,
  visibleLevels: readonly number[],
):
  | { readonly kind: "unknown" }
  | { readonly kind: "uniform"; readonly source: number }
  | {
      readonly kind: "partial";
      readonly knownLevels: number;
      readonly totalLevels: number;
      readonly sources: readonly number[];
    }
  | { readonly kind: "mixed"; readonly sources: readonly number[] } {
  const routes = destination.routes.filter(({ level }) =>
    visibleLevels.includes(level),
  );
  if (routes.length === 0) return { kind: "unknown" };
  const knownLevels = new Set(routes.map(({ level }) => level)).size;
  const sources = [...new Set(routes.map(({ source }) => source))].sort(
    (left, right) => left - right,
  );
  if (knownLevels < visibleLevels.length) {
    return {
      kind: "partial",
      knownLevels,
      totalLevels: visibleLevels.length,
      sources,
    };
  }
  if (sources.length === 1)
    return { kind: "uniform", source: sources[0] as number };
  return { kind: "mixed", sources };
}

function destinationRouteTruthLabel(
  destination: RouterDestinationEntry,
  visibleLevels: readonly number[],
  sourceLabels: ReadonlyMap<number, string | null>,
  truthReady = true,
  showsLevels = true,
  noRouteLabel = "Unknown",
): string {
  const routesByLevel = new Map(
    destination.routes.map((route) => [route.level, route.source]),
  );
  if (!showsLevels) {
    const source =
      visibleLevels[0] === undefined
        ? undefined
        : routesByLevel.get(visibleLevels[0]);
    const prefix = truthReady
      ? "Current route"
      : "Route truth is stale. Last observed route";
    return source === undefined
      ? `${prefix}: ${noRouteLabel.toLowerCase()}`
      : `${prefix}: ${sourceDisplayName(sourceLabels, source)}, source address ${String(source)}`;
  }
  const prefix = truthReady
    ? "Current routes"
    : "Route truth is stale. Last observed routes";
  return `${prefix}: ${visibleLevels
    .map((level): string => {
      const source = routesByLevel.get(level);
      return source === undefined
        ? `Level ${String(level)}, ${noRouteLabel.toLowerCase()}`
        : `Level ${String(level)}, ${sourceDisplayName(
            sourceLabels,
            source,
          )}, source address ${String(source)}`;
    })
    .join("; ")}`;
}

export function destinationDisplayName(state: RouterState, address: number): string {
  return (
    destinationForAddress(state, address)?.label ??
    `Destination ${String(address)}`
  );
}

function routeSourceSummary(
  sources: readonly (number | null)[],
  sourceLabels: ReadonlyMap<number, string | null>,
  noRouteLabel = "Unknown",
): string {
  const known = [
    ...new Set(sources.filter((source): source is number => source !== null)),
  ].sort((left, right) => left - right);
  if (known.length === 0)
    return noRouteLabel === "Unknown" ? "Unknown route truth" : noRouteLabel;
  if (known.length === 1 && !sources.includes(null)) {
    const source = known[0] as number;
    return `${sourceDisplayName(sourceLabels, source)} · ${String(source)}`;
  }
  const names = known
    .map(
      (source) =>
        `${sourceDisplayName(sourceLabels, source)} · ${String(source)}`,
    )
    .join(" + ");
  return sources.includes(null) ? `Partial · ${names}` : names;
}

export function formatLevelRanges(levelsValue: readonly number[]): string {
  const levels = [...new Set(levelsValue)].sort((left, right) => left - right);
  if (levels.length === 0) return "No levels";
  const ranges: string[] = [];
  let start = levels[0] as number;
  let end = start;
  for (const level of levels.slice(1)) {
    if (level === end + 1) {
      end = level;
      continue;
    }
    ranges.push(
      start === end ? `L${String(start)}` : `L${String(start)}–${String(end)}`,
    );
    start = level;
    end = level;
  }
  ranges.push(
    start === end ? `L${String(start)}` : `L${String(start)}–${String(end)}`,
  );
  return ranges.join(", ");
}

function draftStatusLabel(status: RouterDraftMapping["status"]): string {
  switch (status) {
    case "staged":
      return "Staged";
    case "submitting":
      return "Sending";
    case "pending":
      return "Waiting for router";
    case "confirmed":
      return "Confirmed";
    case "conflict":
      return "Conflict";
    case "failed":
      return "Failed";
    case "unconfirmed":
      return "Not confirmed";
    case "stale":
      return "Out of date";
  }
}

function draftActivityLabel(draft: RouterDraftMapping): string {
  const counts = new Map<
    RouterDraftMapping["targets"][number]["status"],
    number
  >();
  for (const target of draft.targets) {
    counts.set(target.status, (counts.get(target.status) ?? 0) + 1);
  }
  if (counts.size <= 1) return draftStatusLabel(draft.status);
  return [...counts.entries()]
    .map(
      ([status, count]) =>
        `${String(count)} ${compactTargetStatusLabel(status)}`,
    )
    .join(" · ");
}

function compactTargetStatusLabel(
  status: RouterDraftMapping["targets"][number]["status"],
): string {
  return draftStatusLabel(status).toLocaleLowerCase();
}

function dispatchOutcomeLabel(outcome: string | null): string {
  if (outcome === null) return "not sent";
  return outcome.split("_").join(" ");
}

/** Why a route failed or was not confirmed, in words for the card. Null when nothing was reported. */
function draftFailureReason(draft: RouterDraftMapping): string | null {
  if (draft.status !== "failed" && draft.status !== "unconfirmed") return null;
  const reported = [
    ...new Set(
      draft.dispatchDiagnostics.length > 0
        ? draft.dispatchDiagnostics
        : draft.targets.flatMap(({ dispatchOutcome }) =>
            dispatchOutcome === null ? [] : [dispatchOutcome],
          ),
    ),
  ].filter((outcome) => !/^(accepted|ok|sent|success)/iu.test(outcome));
  if (reported.length === 0)
    return draft.status === "unconfirmed"
      ? "the router did not confirm it"
      : null;
  return reported.map(dispatchOutcomeLabel).join(", ");
}

function stagedCountLabel(mappings: number): string {
  return `${String(mappings)} ${mappings === 1 ? "route" : "routes"} staged`;
}

function takeUnavailableReason(state: RouterState): string {
  if (state.transport !== "connected")
    return connectionPresentationLabel(state.transport);
  if (state.sync !== "ready" || state.resyncRequired)
    return "Routes are out of date";
  if (state.drafts.length === 0) return "No routes staged";
  if (
    state.drafts.some((draft) =>
      draft.expected.some(
        ({ level, source }) =>
          source !== null && sourceAt(state, draft.destination, level) === null,
      ),
    )
  ) {
    return "A current route is not known";
  }
  if (state.drafts.some(({ status }) => status === "conflict"))
    return "The router changed since a route was staged";
  if (state.drafts.some(({ status }) => status === "submitting"))
    return "Sending";
  if (state.drafts.some(({ status }) => status === "pending"))
    return "Waiting for router";
  if (state.drafts.some(({ status }) => status === "failed"))
    return "A route failed. Try it again or remove it";
  if (state.drafts.some(({ status }) => status === "unconfirmed")) {
    return "A route was not confirmed. Try it again or remove it";
  }
  if (
    state.drafts.some(
      ({ baselineGeneration }) =>
        baselineGeneration !== state.version.generation,
    )
  ) {
    return "The router changed since a route was staged";
  }
  return "Review staged routes";
}

function draftStatusAnnouncement(
  drafts: readonly RouterDraftMapping[],
): string {
  if (drafts.length === 0) return "No routes staged";
  const counts = new Map<string, number>();
  for (const draft of drafts) {
    const label = draftStatusLabel(draft.status);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts]
    .map(([label, count]) => `${String(count)} ${label.toLocaleLowerCase()}`)
    .join(", ");
}

function pendingDraftLabel(drafts: readonly RouterDraftMapping[]): string {
  const pending = drafts.filter(
    ({ status }) => status === "pending" || status === "submitting",
  );
  const count = pending.length > 0 ? pending.length : drafts.length;
  const qualifier = pending.length > 0 ? "pending " : "";
  return `${String(count)} ${qualifier}${count === 1 ? "route" : "routes"}`;
}

export function numberArraysEqual(
  left: readonly number[],
  right: readonly number[],
): boolean {
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}

function handleConfirmationDialogKeyDown(
  event: React.KeyboardEvent<HTMLDivElement>,
  onDismiss: () => void,
): void {
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    onDismiss();
    return;
  }
  if (event.key !== "Tab") return;
  const focusable = [
    ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
      "button:not(:disabled)",
    ),
  ];
  if (focusable.length === 0) return;
  const first = focusable[0] as HTMLButtonElement;
  const last = focusable.at(-1) as HTMLButtonElement;
  const active = event.currentTarget.ownerDocument.activeElement;
  if (
    event.shiftKey &&
    (active === first || !event.currentTarget.contains(active))
  ) {
    event.preventDefault();
    last.focus();
  } else if (
    !event.shiftKey &&
    (active === last || !event.currentTarget.contains(active))
  ) {
    event.preventDefault();
    first.focus();
  }
}

export function normalizedSearch(value: string): string | null {
  const normalized = sanitizeSearchInput(value).trim();
  return normalized.length === 0 ? null : normalized;
}

function sanitizeSearchInput(value: string): string {
  return value
    .replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/gu, "")
    .slice(0, MAX_ROUTER_SEARCH_LENGTH);
}

export function destinationPageLimit(levels: number): number {
  const safeLevels = Math.max(1, Math.floor(levels));
  return Math.max(
    1,
    Math.min(
      MAX_ROUTER_PAGE_ENTRIES,
      Math.floor(MAX_ROUTER_BOOTSTRAP_CROSSPOINTS / safeLevels),
    ),
  );
}

export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debouncedValue, setDebouncedValue] = useState(value);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setDebouncedValue(value);
    }, delayMs);
    return () => {
      window.clearTimeout(timeout);
    };
  }, [delayMs, value]);

  return debouncedValue;
}

export function sourceDisplayName(
  sourceLabels: ReadonlyMap<number, string | null>,
  address: number,
): string {
  return sourceLabels.get(address) ?? `Source ${String(address)}`;
}

export function routeTruthIsReady(state: RouterState): boolean {
  return state.sync === "ready" && !state.resyncRequired;
}

export function pageRequestIdentity(
  state: RouterState,
  resource: "sources" | "destinations",
  query: {
    readonly levels: readonly number[];
    readonly search: string | null;
    readonly source: number | null;
  },
): string {
  return [
    state.connectionId,
    state.version.generation,
    String(state.version.revision),
    String(state.labelRevision),
    resource,
    query.search ?? "",
    String(query.source ?? ""),
    query.levels.join(","),
  ].join(":");
}

export function pageListIdentity(
  state: RouterState,
  resource: "sources" | "destinations",
  query: {
    readonly levels: readonly number[];
    readonly search: string | null;
    readonly source: number | null;
  },
): string {
  return [
    state.connectionId,
    state.version.generation,
    resource,
    query.search ?? "",
    String(query.source ?? ""),
    query.levels.join(","),
  ].join(":");
}

function useFilteredDestinationReload(
  enabled: boolean,
  generation: string,
  revision: number,
  loadPage: (afterAddress: number | null) => Promise<void>,
): void {
  const latestRef = useRef({ enabled, generation, loadPage, revision });
  const versionRef = useRef({ generation, revision });
  const activeRef = useRef(false);
  const trailingRef = useRef(false);
  const disposedRef = useRef(false);

  useLayoutEffect(() => {
    latestRef.current = { enabled, generation, loadPage, revision };
  }, [enabled, generation, loadPage, revision]);

  useEffect(() => {
    disposedRef.current = false;
    return () => {
      disposedRef.current = true;
      trailingRef.current = false;
    };
  }, []);

  useEffect(() => {
    const previous = versionRef.current;
    versionRef.current = { generation, revision };
    if (
      !enabled ||
      previous.generation !== generation ||
      previous.revision === revision
    ) {
      if (!enabled || previous.generation !== generation)
        trailingRef.current = false;
      return;
    }

    trailingRef.current = true;
    const timeout = window.setTimeout(() => {
      if (activeRef.current || disposedRef.current) return;
      activeRef.current = true;
      void (async () => {
        try {
          while (
            trailingRef.current &&
            latestRef.current.enabled &&
            !disposedRef.current
          ) {
            trailingRef.current = false;
            await latestRef.current.loadPage(null).catch(() => undefined);
          }
        } finally {
          activeRef.current = false;
        }
      })();
    }, ROUTER_FILTER_REFRESH_DELAY_MS);
    return () => {
      window.clearTimeout(timeout);
    };
  }, [enabled, generation, loadPage, revision]);
}

export function useRouterPageLoader(
  identity: string,
  requestPage: (afterAddress: number | null) => Promise<void>,
): {
  readonly failedAfterAddress: number | null;
  readonly loadPage: (afterAddress: number | null) => Promise<void>;
  readonly phase: RouterPageLoadPhase;
} {
  const latestRequestRef = useRef({ identity, requestPage });
  useLayoutEffect(() => {
    latestRequestRef.current = { identity, requestPage };
  }, [identity, requestPage]);
  const inFlightRef = useRef(new Map<string, Promise<void>>());
  const [loadState, setLoadState] = useState<RouterPageLoadState>({
    afterAddress: null,
    identity,
    phase: "idle",
  });

  const loadPage = useCallback((afterAddress: number | null): Promise<void> => {
    const current = latestRequestRef.current;
    const requestKey = `${current.identity}:${String(afterAddress ?? "")}`;
    const existing = inFlightRef.current.get(requestKey);
    if (existing !== undefined) return existing;

    setLoadState({
      afterAddress,
      identity: current.identity,
      phase: "loading",
    });
    const request = current.requestPage(afterAddress).then(
      () => {
        if (latestRequestRef.current.identity === current.identity) {
          setLoadState({
            afterAddress: null,
            identity: current.identity,
            phase: "idle",
          });
        }
      },
      (error: unknown) => {
        if (latestRequestRef.current.identity === current.identity) {
          setLoadState({
            afterAddress,
            identity: current.identity,
            phase: "failed",
          });
        }
        throw error;
      },
    );
    inFlightRef.current.set(requestKey, request);
    void request.then(
      () => {
        if (inFlightRef.current.get(requestKey) === request)
          inFlightRef.current.delete(requestKey);
      },
      () => {
        if (inFlightRef.current.get(requestKey) === request)
          inFlightRef.current.delete(requestKey);
      },
    );
    return request;
  }, []);

  return {
    failedAfterAddress:
      loadState.identity === identity && loadState.phase === "failed"
        ? loadState.afterAddress
        : null,
    loadPage,
    phase: loadState.identity === identity ? loadState.phase : "idle",
  };
}

export function useCoalescedFirstPageReload(
  enabled: boolean,
  identity: string,
  loadPage: (afterAddress: number | null) => Promise<void>,
): void {
  const latestRef = useRef({ enabled, identity, loadPage });
  useLayoutEffect(() => {
    latestRef.current = { enabled, identity, loadPage };
  }, [enabled, identity, loadPage]);
  const activeRef = useRef(false);
  const processedIdentityRef = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      processedIdentityRef.current = null;
      return;
    }
    if (processedIdentityRef.current === identity || activeRef.current) return;

    const drain = async (): Promise<void> => {
      if (activeRef.current) return;
      activeRef.current = true;
      try {
        while (latestRef.current.enabled) {
          const current = latestRef.current;
          if (processedIdentityRef.current === current.identity) break;
          processedIdentityRef.current = current.identity;
          try {
            await current.loadPage(null);
          } catch {
            // The loader exposes failure state and an explicit retry. Keep the
            // live Router session running and do not spin on the same stamp.
          }
        }
      } finally {
        activeRef.current = false;
      }
    };
    void drain();
  }, [enabled, identity]);
}

function isEnabledOperatingRouterConnection(
  connection: ConnectionView,
): connection is OperatingRouterConnectionView {
  return (
    connection.enabled &&
    (connection.type === "ross-ultrix-ogp" ||
      connection.type === "evertz-quartz" ||
      connection.type === "blackmagic-videohub" ||
      connection.type === "aja-kumo")
  );
}
