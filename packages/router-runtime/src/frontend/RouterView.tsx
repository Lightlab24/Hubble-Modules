import { Ellipsis, Trash2 } from "lucide-react";
import {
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
import type { RouterConnection } from "./use-router-state.js";
import {
  VirtualRouterList,
  type VirtualRouterSelectionGesture,
} from "./VirtualRouterList.js";
import { SettingSwitch } from "./SettingSwitch.js";
import type { MenuItem } from "@hubble/module-sdk/page-kit";
import { useKitMenu, useQuestion } from "./kit-controls.js";
import {
  KitMenuButton,
  TABS_FOLD_QUERY,
  TABS_ROW_MARKS,
  TabsChoice,
  ViewChoice,
} from "./router-kit-adapter.js";
import {
  DEFAULT_DESTINATIONS_LAYOUT,
  withKeptLevel,
  type DestinationsLayout,
} from "../destinations-layout.js";
import { RouteSendQueue } from "./route-send-queue.js";
import { pinnedStrip } from "./pinned-strip.js";
import { RoutesSheet } from "./RoutesSheet.js";
import {
  columnLevel,
  draftRouteOverlays,
  draftsNeedingAttention,
  routeCellKey,
  routePicksFromEdit,
  routeSendOutcome,
  routesSheetColumns,
  routesSheetRowsMatching,
  sourceChoices,
  sourcesFold,
  stagedChangesFromEdit,
  type RouteCellOverlay,
  type RouteEditBatch,
  type RoutePick,
} from "./routes-sheet-model.js";
import "./router.css";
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
export const ROUTER_LIST_OVERSCAN = 6;

/**
 * How Routes and Salvos show: "routes" is Destinations (once the Spreadsheet) and "patch" is
 * Matrix. Saved preferences and sidebar windows keep these older names.
 */
export type RouterPageView = "patch" | "routes";
/** What the page shows: live routes, saved salvos, the router's names, or its settings. */
export type RouterPageTab = "routes" | "salvos" | "names" | "settings";

/** What this router's Patch view calls a level with no reported source. */
export const NoRouteLabelContext = createContext("Unknown");
export const UNASSIGNED_LABEL = "Unassigned";

const ROUTER_PAGE_VIEWS: readonly {
  readonly id: RouterPageView;
  readonly label: string;
}[] = [
  { id: "routes", label: "Destinations" },
  { id: "patch", label: "Matrix" },
];

const ROUTER_PAGE_TABS: readonly {
  readonly id: RouterPageTab;
  readonly label: string;
}[] = [
  { id: "routes", label: "Routes" },
  { id: "salvos", label: "Salvos" },
  { id: "names", label: "Names" },
  { id: "settings", label: "Settings" },
];

/**
 * A window this narrow keeps the header to one line and both pill groups to one row: the
 * version, the note, the revision number and the word More drop, and Settings moves into More.
 */
const NARROW_PAGE_WIDTH = 480;
/** Under this width the last line says "3 staged" for "3 routes staged". */
const NARROW_STRIP_WIDTH = 760;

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
  /** Buttons about the whole page, placed in the header before More. */
  readonly headerActions?: React.ReactNode;
  /** What the Settings tab holds. Without it the page has no Settings tab. */
  readonly settings?: React.ReactNode;
  /** The Destinations view's Sources lane as last left: folded, and the levels kept. */
  readonly destinationsLayout?: DestinationsLayout;
  /** The operator folded or opened the Sources lane, or ticked a level to keep. */
  readonly onDestinationsLayoutChange?: (layout: DestinationsLayout) => void;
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
  headerActions = null,
  settings = null,
  destinationsLayout = DEFAULT_DESTINATIONS_LAYOUT,
  onDestinationsLayoutChange,
}: RouterViewProps): React.JSX.Element {
  const [pageView, setPageView] = useState<RouterPageView>(initialPageView);
  const narrow = useNarrowWindow(NARROW_PAGE_WIDTH);
  // The kit folds Settings out of the tab row at the same width; More lists it then.
  const tabsFolded = useMediaQuery(TABS_FOLD_QUERY);
  const [chosenTab, setChosenTab] = useState<RouterPageTab>(initialTab);
  const wantedTab = fixedTab ?? chosenTab;
  const tab: RouterPageTab =
    (wantedTab === "salvos" && salvos === null) ||
    (wantedTab === "names" && names === null) ||
    (wantedTab === "settings" && settings === null)
      ? "routes"
      : wantedTab;
  const pageTabs = useMemo(
    () =>
      ROUTER_PAGE_TABS.filter(
        ({ id }) =>
          id === "routes" ||
          (id === "salvos" && salvos !== null) ||
          (id === "names" && names !== null) ||
          (id === "settings" && settings !== null),
      ),
    [names, salvos, settings],
  );
  const chooseTab = useCallback(
    (id: RouterPageTab): void => {
      if (id === tab) return;
      setChosenTab(id);
      onTabChange?.(id);
    },
    [onTabChange, tab],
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

  const refreshEnabled =
    state !== null &&
    state.selection.destination !== null &&
    state.transport === "connected" &&
    state.sync === "ready" &&
    !state.resyncRequired;

  const brand =
    selectedConnection?.type === "aja-kumo"
      ? "AJA KUMO"
      : selectedConnection?.type === "blackmagic-videohub"
        ? "Blackmagic Videohub"
        : selectedConnection?.type === "evertz-quartz"
          ? "Evertz Quartz"
          : selectedConnection?.type === "ross-ultrix-ogp"
            ? "Ross Ultrix"
            : null;
  const scope =
    selectedConnection?.type === "ross-ultrix-ogp" ||
    selectedConnection?.type === "evertz-quartz"
      ? multiLevelScope(selectedConnection)
      : selectedConnection?.type === "blackmagic-videohub" ||
          selectedConnection?.type === "aja-kumo"
        ? videohubScope(selectedConnection, state)
        : null;
  const refreshUnavailable = refreshEnabled
    ? undefined
    : state?.selection.destination == null
      ? "Select a destination first"
      : "Not available until the router is connected";

  // Destinations | Matrix: the page's view, which Routes and Salvos both follow. Names and
  // Settings have one form each, so there it stays in place, dimmed.
  const viewChoiceProps = {
    label: "Show as",
    options: ROUTER_PAGE_VIEWS,
    value: pageView,
    disabledReason:
      tab === "names"
        ? "Names has one view"
        : tab === "settings"
          ? "Settings has one view"
          : undefined,
    onChange: (id: RouterPageView) => {
      setPageView(id);
      onPageViewChange?.(id);
    },
  };

  // Things about the whole page that are not a view: the two refreshes, and Settings in a
  // narrow window.
  const moreItems = (): readonly MenuItem[] => [
    {
      id: "refresh-names",
      label: refreshingRouterNames ? "Refreshing router names" : "Refresh router names",
      ...(routerConnections.length === 0
        ? { disabledReason: "No router connection" }
        : refreshingRouterNames
          ? { disabledReason: "Already refreshing" }
          : {}),
      onSelect: () => {
        if (!refreshingRouterNames) onRefreshRouterNames?.();
      },
    },
    {
      id: "refresh-destinations",
      label: "Refresh selected destinations",
      ...(refreshUnavailable === undefined
        ? {}
        : { disabledReason: refreshUnavailable }),
      onSelect: () => {
        router.refreshSelectedDestinations();
      },
    },
    ...(tabsFolded && settings !== null && fixedTab === null
      ? [
          {
            id: "settings",
            label: "Settings",
            group: "page",
            ...(tab === "settings" ? { note: "Open" } : {}),
            onSelect: () => {
              chooseTab("settings");
            },
          },
        ]
      : []),
  ];

  return (
    <section
      id="hubble-router-panel"
      className="router-view"
      aria-label="Router"
      aria-labelledby="hubble-router-tab"
    >
      <header data-hubble-page-header>
        <div data-hubble-page-header-words>
          <h1 data-hubble-page-header-title>Router</h1>
          {moduleVersion && !narrow ? (
            <span data-hubble-page-header-version>v{moduleVersion}</span>
          ) : null}
          {narrow ? null : (
            <span
              data-hubble-page-header-note
              aria-label={scope?.label}
              data-hubble-tip={scope?.tip}
            >
              {[
                brand,
                routerConnections.length === 1
                  ? routerConnections[0]!.name
                  : null,
                scope?.text,
              ]
                .filter((part) => part != null && part !== "")
                .join(" · ")}
            </span>
          )}
        </div>

        {routerConnections.length > 1 ? (
          // One connection is not a choice: its name is in the header's note.
          <select
            data-hubble-field
            data-hubble-key="router-connection"
            className="router-connection-select"
            aria-label="Router connection"
            value={selectedConnection?.connectionId ?? ""}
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
        ) : null}

        <span data-hubble-spacer />

        <span data-hubble-page-header-status>
          {selectedConnection?.simulated === true ? (
            <span
              data-hubble-status
              data-tone="simulated"
              data-hubble-tip="A stand-in router inside Hubble. Nothing goes on the network."
            >
              Simulated
            </span>
          ) : null}
          <RouterPhaseStatus
            state={state}
            status={router.status}
            short={narrow}
          />
        </span>

        <span data-hubble-page-header-actions>
          {headerActions}
          <KitMenuButton
            label="More"
            keyName="more"
            align="end"
            iconOnly={narrow}
            items={moreItems}
          >
            {narrow ? null : "More"}
            <Ellipsis aria-hidden="true" size={14} />
          </KitMenuButton>
        </span>
      </header>

      {fixedTab === null && (pageTabs.length > 1 || showViewTabs) ? (
        <div
          {...{ [TABS_ROW_MARKS.row]: "" }}
          className="router-tab-row"
        >
          <nav data-hubble-tabs role="tablist" aria-label="Router views">
            {pageTabs.map(({ id, label }) => (
              <button
                key={id}
                role="tab"
                type="button"
                data-hubble-key={`router-tab-${id}`}
                {...(id === "settings" ? { [TABS_ROW_MARKS.fold]: "" } : {})}
                aria-selected={tab === id}
                aria-controls="router-tab-panel"
                tabIndex={tab === id ? undefined : -1}
                onClick={() => {
                  chooseTab(id);
                }}
              >
                {label}
              </button>
            ))}
          </nav>
          {showViewTabs ? <TabsChoice {...viewChoiceProps} /> : null}
        </div>
      ) : showViewTabs && fixedTab === "salvos" ? (
        // A Salvos window from the sidebar has no tabs, but follows the view as the page does.
        <div
          className="router-view-toolbar"
          data-hubble-strip="toolbar"
          role="toolbar"
          aria-label="Salvos view"
        >
          <ViewChoice {...viewChoiceProps} />
        </div>
      ) : null}

      <NoRouteLabelContext.Provider
        value={
          selectedConnection?.type === "ross-ultrix-ogp"
            ? UNASSIGNED_LABEL
            : "Unknown"
        }
      >
        <div className="router-body" id="router-tab-panel">
          <RouterBody
            automaticTake={automaticTake}
            onRouteFailure={onRouteFailure}
            salvos={tab === "salvos" ? salvos : null}
            names={tab === "names" ? names : null}
            settings={tab === "settings" ? settings : null}
            view={pageView}
            connectionCount={routerConnections.length}
            selectedConnection={selectedConnection}
            router={router}
            state={state}
            onAutomaticTakeChange={onAutomaticTakeChange}
            destinationsLayout={destinationsLayout}
            onDestinationsLayoutChange={onDestinationsLayoutChange}
          />
        </div>
      </NoRouteLabelContext.Provider>
    </section>
  );
}

/** Whether the page's window is at most `width` wide. */
function useNarrowWindow(width: number): boolean {
  return useMediaQuery(`(max-width: ${String(width)}px)`);
}

/** Whether a media query matches the page's window now. */
function useMediaQuery(query: string): boolean {
  const [narrow, setNarrow] = useState(
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia(query).matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(query);
    const changed = (): void => {
      setNarrow(media.matches);
    };
    changed();
    media.addEventListener("change", changed);
    return () => {
      media.removeEventListener("change", changed);
    };
  }, [query]);
  return narrow;
}

function RouterBody({
  automaticTake,
  connectionCount,
  onAutomaticTakeChange,
  onRouteFailure,
  salvos,
  names,
  settings,
  selectedConnection,
  router,
  state,
  view,
  destinationsLayout,
  onDestinationsLayoutChange,
}: {
  readonly automaticTake: boolean;
  readonly onRouteFailure: ((message: string) => void) | undefined;
  readonly salvos: SalvoModel | null;
  readonly names: NamesModel | null;
  readonly settings: React.ReactNode;
  readonly view: RouterPageView;
  readonly onAutomaticTakeChange: ((enabled: boolean) => void) | undefined;
  readonly connectionCount: number;
  readonly selectedConnection: OperatingRouterConnectionView | undefined;
  readonly router: RouterConnection;
  readonly state: RouterState | null;
  readonly destinationsLayout: DestinationsLayout;
  readonly onDestinationsLayoutChange:
    | ((layout: DestinationsLayout) => void)
    | undefined;
}): React.JSX.Element {
  // Settings are the page's and the workspace's, not the route stream's: they open whatever the
  // router is doing.
  if (settings !== null && settings !== undefined)
    return <div className="router-settings-tab">{settings}</div>;

  if (connectionCount === 0) {
    return (
      <RouterEmptyState title="No Router connection available">
        Add or enable a router module in Module Connections for this workspace
        to view and patch routes.
      </RouterEmptyState>
    );
  }

  if (selectedConnection === undefined) {
    return (
      <RouterEmptyState title="Choose a Router connection">
        Select an enabled router connection to see its routes.
      </RouterEmptyState>
    );
  }

  if (router.status === "failed") {
    return (
      <div className="router-page-state">
        <div data-hubble-state="failed" role="alert">
          <div data-hubble-notice data-tone="failure">
            {/* The words the installed module has for this state (owner decision 15). */}
            <strong data-hubble-notice-title>Router stream unavailable</strong>
            <p data-hubble-notice-body>
              The route stream could not be opened. Confirm the connection, then
              retry.
            </p>
            <div data-hubble-notice-actions>
              <button
                data-hubble-button="other"
                data-hubble-key="reconnect"
                type="button"
                onClick={() => {
                  router.reconnect();
                }}
              >
                Retry Router connection
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (state === null || router.status === "connecting") {
    return (
      <div
        className="router-page-state"
        data-hubble-state="loading"
        role="status"
      >
        <span data-hubble-spinner />
        Opening Router stream
      </div>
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
        connection={selectedConnection}
        destinationsLayout={destinationsLayout}
        onDestinationsLayoutChange={onDestinationsLayoutChange}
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
      destinationsLayout={destinationsLayout}
      onDestinationsLayoutChange={onDestinationsLayoutChange}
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

interface RouterScope {
  /** What the header's note shows. */
  readonly text: string;
  /** What a screen reader calls it. */
  readonly label: string;
  /** The same in a sentence, under the pointer. */
  readonly tip: string;
}

/**
 * The addresses in use on an Ultrix or Quartz. An Ultrix says how many it has, so the range is
 * what Hubble loaded, with the router's total beside it when a setting holds some back.
 */
function multiLevelScope(
  connection: Extract<
    ConnectionView,
    { readonly type: "ross-ultrix-ogp" | "evertz-quartz" }
  >,
): RouterScope {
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
  return {
    text: `${sources} · ${destinations} · ${levels}`,
    label:
      connection.type === "evertz-quartz"
        ? "Configured Quartz range"
        : "Configured OGP range",
    tip: `Watching ${sources.toLowerCase()}, ${destinations.toLowerCase()}, ${levels.toLowerCase()}`,
  };
}

function videohubScope(
  connection: Extract<
    ConnectionView,
    { readonly type: "blackmagic-videohub" | "aja-kumo" }
  >,
  state: RouterState | null,
): RouterScope {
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
  return {
    text: `${sourceScope} · ${destinationScope}`,
    label: "Active Videohub range",
    tip: `${modelName} · Watching ${sourceScope.toLowerCase()}, ${destinationScope.toLowerCase()}`,
  };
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

/** Why the page has nothing to show, and the first step. Hubble draws it. */
function RouterEmptyState({
  children,
  title,
}: {
  readonly children: React.ReactNode;
  readonly title: string;
}): React.JSX.Element {
  return (
    <div className="router-page-state" data-hubble-state="empty" role="status">
      <h2 data-hubble-state-title>{title}</h2>
      <p data-hubble-state-body>{children}</p>
    </div>
  );
}

/** A route Automatic Take sent from the Destinations sheet that did not happen. */
interface FailedPick {
  readonly id: string;
  readonly pick: RoutePick;
  readonly reason: string;
}

function RouterWorkspace({
  automaticTake,
  destinationLocks,
  destinationsLayout,
  onDestinationsLayoutChange,
  onAutomaticTakeChange,
  onRouteFailure,
  router,
  showsLevels,
  state,
  view,
}: {
  readonly destinationsLayout: DestinationsLayout;
  readonly onDestinationsLayoutChange:
    | ((layout: DestinationsLayout) => void)
    | undefined;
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
  const [pendingRouteReplacement, setPendingRouteReplacement] = useState<
    number | null
  >(null);
  const [replaceSourceCandidate, setReplaceSourceCandidate] = useState<
    number | null
  >(null);
  const [clearStagedOpen, setClearStagedOpen] = useState(false);
  const destinationSelectionAnchorRef = useRef<number | null>(null);
  const sheetActive = view === "routes";
  // Hubble draws the Routes sheet's zoom control here, at the end of its toolbar. A ref, not state:
  // the sheet mounts its zoom in the commit that draws it, with the slot already in place.
  const sheetZoomSlot = useRef<HTMLSpanElement | null>(null);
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
  // Routes Automatic Take sent that did not happen: each shows in its cells and in a row over
  // the last line with Try again and Remove, never in a toast.
  const [failedPicks, setFailedPicks] = useState<readonly FailedPick[]>([]);
  const failedPickCount = useRef(0);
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
        onFailure: (message, failed) => {
          if (failed.length === 0) {
            routeQueueContext.current.onRouteFailure?.(message);
            return;
          }
          setFailedPicks((current) => [
            ...withoutPicks(current, failed),
            ...failed.map((pick) => ({
              id: `failed-${String(++failedPickCount.current)}`,
              pick,
              reason: message,
            })),
          ]);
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
  const failedPickOverlays = useMemo(() => {
    const overlays = new Map<string, RouteCellOverlay>();
    for (const { pick, reason } of failedPicks)
      for (const level of pick.levels)
        overlays.set(routeCellKey(pick.destination, level), {
          source: pick.source,
          phase: "failed",
          reason,
        });
    return overlays;
  }, [failedPicks]);
  const sheetOverlay = useCallback(
    (destination: number, level: number) =>
      routeQueue.overlay(destination, level) ??
      draftOverlays.get(routeCellKey(destination, level)) ??
      failedPickOverlays.get(routeCellKey(destination, level)),
    // The queue is mutable; its revision says when its answers change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draftOverlays, failedPickOverlays, routeQueue, routeQueueRevision],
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
        // One pick routes the cell, and every other selected destination it was made for.
        const picks = routePicksFromEdit(batch, sheetColumns);
        if (picks === null) {
          onRouteFailure?.(
            "Paste and fill don't send routes. Type in a cell to pick a source.",
          );
          return;
        }
        // A later Take must not put back what these cells held before this route.
        router.changeStagedRoutes(
          picks.map((pick) => ({
            destination: pick.destination,
            levels: pick.levels,
            source: null,
          })),
        );
        setFailedPicks((current) => withoutPicks(current, picks));
        for (const pick of picks) routeQueue.enqueue(pick);
        return;
      }
      const changes = stagedChangesFromEdit(batch, sheetColumns, (source) =>
        sheetLabels.has(source),
      );
      const outcome =
        changes === null ? "invalid" : router.changeStagedRoutes(changes);
      const refusal = SHEET_STAGING_REFUSALS[outcome];
      if (refusal !== undefined) onRouteFailure?.(refusal);
      // A new pick on a cell whose automatic route failed replaces that failure.
      else if (changes !== null)
        setFailedPicks((current) => withoutPicks(current, changes));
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
          // A search field's Escape clears it; Hubble's own pieces close themselves.
          (target.closest("[data-hubble-field]") !== null ||
            target.closest(".router-workspace") === null)
        ) {
          return;
        }
        event.preventDefault();
        router.clearSelection();
        destinationSelectionAnchorRef.current = null;
        setPendingRouteReplacement(null);
        setReplaceSourceCandidate(null);
        setClearStagedOpen(false);
      }}
    >
      {sheetActive ? (
        <section
          className="router-pane router-sheet-pane router-destinations-pane"
          aria-label="Routes by destination and level"
        >
          <div
            data-hubble-strip="toolbar"
            role="toolbar"
            aria-label="Routes sheet tools"
          >
            <RouterSearchField
              id="routes-sheet"
              label="Search destinations"
              placeholder="Search destinations"
              value={sheetSearchInput}
              onChange={setSheetSearchInput}
            />
            <span data-hubble-spacer />
            {sourcesFold(sheetColumns) ? (
              // Which levels the folded Sources lane keeps beside All.
              <KitMenuButton
                label="Columns"
                keyName="sheet-columns"
                align="end"
                groupLabels={{ fold: "Show when folded" }}
                items={() =>
                  sheetColumns.flatMap((column) => {
                    const level = columnLevel(column);
                    return level === null
                      ? []
                      : [
                          {
                            id: column.id,
                            label: column.label,
                            group: "fold",
                            checked: destinationsLayout.keptLevels.includes(level),
                            onSelect: () => {
                              onDestinationsLayoutChange?.(
                                withKeptLevel(
                                  destinationsLayout,
                                  level,
                                  !destinationsLayout.keptLevels.includes(level),
                                ),
                              );
                            },
                          },
                        ];
                  })
                }
              >
                Columns
              </KitMenuButton>
            ) : null}
            <span ref={sheetZoomSlot} />
          </div>
          <div className="router-list-frame" data-hubble-region>
            <RoutesSheet
              state={state}
              columns={sheetColumns}
              layout={destinationsLayout}
              onLayoutChange={(layout) => {
                onDestinationsLayoutChange?.(layout);
              }}
              destinationCount={destinationModel.totalCount}
              automaticTake={automaticTake}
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
                .join(",")}|${failedPicks
                .map(({ id, pick }) => `${id}:${pick.levels.join("+")}`)
                .join(",")}`}
              onEdit={editRoutesFromSheet}
              onError={(message) => {
                onRouteFailure?.(message);
              }}
              zoomSlot={sheetZoomSlot}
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
              onClearSearch={() => {
                setSheetSearchInput("");
              }}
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
            <div
              data-hubble-strip="toolbar"
              role="toolbar"
              aria-label="Sources tools"
            >
              <RouterPaneHeading
                id="router-sources-title"
                label="Sources"
                loadedCount={sourceModel.items.length}
                totalCount={sourceModel.totalCount}
              />
              <span data-hubble-spacer />
              <RouterSearchField
                id="sources"
                label="Search sources"
                placeholder="Search label or address"
                value={sourceSearchInput}
                onChange={setSourceSearchInput}
              />
            </div>
            <div className="router-list-frame" data-hubble-region>
              <VirtualRouterList
                activeAddress={sourceFocusAddress}
                ariaLabel="Sources"
                busy={sourceBusy}
                className="router-virtual-list"
                keyPrefix="source"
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
                onClearSearch={() => {
                  setSourceSearchInput("");
                }}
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
            <div
              data-hubble-strip="toolbar"
              role="toolbar"
              aria-label="Destinations tools"
            >
              <RouterPaneHeading
                id="router-destinations-title"
                label="Destinations"
                loadedCount={destinationModel.items.length}
                totalCount={destinationModel.totalCount}
              />
              <span data-hubble-spacer />
              <div data-hubble-group>
                <RouterSearchField
                  id="destinations"
                  label="Search destinations"
                  placeholder="Search label or address"
                  value={destinationSearchInput}
                  onChange={setDestinationSearchInput}
                />
              </div>
              {showsLevels ? (
                <div data-hubble-group>
                  <span data-hubble-label>View routes</span>
                  <select
                    data-hubble-field
                    data-hubble-key="view-level"
                    className="router-level-filter"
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
                </div>
              ) : null}
              <div data-hubble-group>
                <SettingSwitch
                  label="Fed only"
                  tip="Show only destinations fed by the selected source"
                  checked={fedOnlyActive}
                  disabled={selectedSource === null || !truthReady}
                  disabledReason={
                    selectedSource === null
                      ? "Select a source to filter by"
                      : "Not available until the routes are current"
                  }
                  onChange={setFedOnly}
                />
              </div>
            </div>
            <div className="router-list-frame" data-hubble-region>
              <VirtualRouterList
                activeAddress={destinationFocusAddress}
                ariaLabel="Destinations"
                busy={destinationBusy}
                className="router-virtual-list"
                keyPrefix="destination"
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
                onClearSearch={() => {
                  setDestinationSearchInput("");
                }}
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

      {sheetActive ? (
        // No staged list: staged routes are in their cells. A route that failed (or needs a
        // look) is the one exception, a row over the last line with Try again and Remove.
        listedDrafts.length === 0 && failedPicks.length === 0 ? null : (
          <section className="router-failed-rows" aria-label="Routes that need a look">
            <StagedRouteList
              drafts={listedDrafts}
              mutationsAvailable={truthReady}
              onCancelRouteReplacement={() => undefined}
              onConfirmRouteReplacement={() => undefined}
              onRebaseMapping={(mappingId) => {
                if (truthReady) router.rebaseMapping(mappingId);
              }}
              onRemoveMapping={(mappingId) => {
                router.removeStagedMapping(mappingId);
              }}
              onRequestRouteReplacement={() => undefined}
              pendingRouteReplacement={null}
              selectedLevels={stagingLevels}
              showsLevels={showsLevels}
              sourceLabels={sourceLabels}
              state={state}
              extraRows={failedPicks.map((failed) => (
                <FailedPickRow
                  key={failed.id}
                  failed={failed}
                  showsLevels={showsLevels}
                  sourceLabels={sourceLabels}
                  state={state}
                  available={sheetEditable}
                  onTryAgain={() => {
                    setFailedPicks((current) =>
                      current.filter(({ id }) => id !== failed.id),
                    );
                    if (automaticTake) routeQueue.enqueue(failed.pick);
                    else
                      router.changeStagedRoutes([
                        {
                          destination: failed.pick.destination,
                          levels: failed.pick.levels,
                          source: failed.pick.source,
                        },
                      ]);
                  }}
                  onRemove={() => {
                    setFailedPicks((current) =>
                      current.filter(({ id }) => id !== failed.id),
                    );
                  }}
                />
              ))}
            />
          </section>
        )
      ) : (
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
        sheet={sheetActive}
        failedPicks={failedPicks.length}
        automaticTake={automaticTake}
        onAutomaticTakeChange={onAutomaticTakeChange}
        batchSource={sheetActive ? null : batchSource}
        clearStagedOpen={truthReady && clearStagedOpen}
        configuredLevels={configuredLevels}
        counts={counts}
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

/** Failed picks less the levels a newer pick or route covers. */
function withoutPicks(
  current: readonly FailedPick[],
  covered: readonly { readonly destination: number; readonly levels: readonly number[] }[],
): readonly FailedPick[] {
  if (covered.length === 0 || current.length === 0) return current;
  const next = current.flatMap((failed) => {
    const levels = failed.pick.levels.filter(
      (level) =>
        !covered.some(
          (route) =>
            route.destination === failed.pick.destination &&
            route.levels.includes(level),
        ),
    );
    if (levels.length === failed.pick.levels.length) return [failed];
    return levels.length === 0
      ? []
      : [{ ...failed, pick: { ...failed.pick, levels } }];
  });
  return next.length === current.length &&
    next.every((failed, index) => failed === current[index])
    ? current
    : next;
}

/** A pane's name in its strip: the kind's swatch, the name, and how many there are. */
export function RouterPaneHeading({
  id,
  label,
  loadedCount,
  totalCount,
}: {
  readonly id: string;
  readonly label: string;
  readonly loadedCount: number;
  readonly totalCount: number;
}): React.JSX.Element {
  return (
    <div data-hubble-group>
      <span data-hubble-swatch />
      <h2 data-hubble-strip-title id={id}>
        {label}
      </h2>
      <span
        data-hubble-label
        data-hubble-tip={`${String(loadedCount)} loaded`}
      >
        {totalCount.toLocaleString("en-US")}
      </span>
    </div>
  );
}

/** What a list says when it has no rows to show, is reading them, or could not. */
export function RouterListStatus({
  busy,
  hasPage,
  itemCount,
  label,
  onClearSearch,
  onRetry,
  phase,
  search,
  totalCount,
}: {
  readonly busy: boolean;
  readonly hasPage: boolean;
  readonly itemCount: number;
  readonly label: "sources" | "destinations";
  readonly onClearSearch?: (() => void) | undefined;
  readonly onRetry: () => Promise<void>;
  readonly phase: RouterPageLoadPhase;
  readonly search: string | null;
  readonly totalCount: number;
}): React.JSX.Element | null {
  if (phase === "failed") {
    return (
      <div data-hubble-state="failed" role="alert">
        <div data-hubble-notice data-tone="failure">
          <strong data-hubble-notice-title>Could not load {label}</strong>
          <p data-hubble-notice-body>
            The router is still connected.
            {itemCount > 0 ? " The rows already loaded are still shown." : ""}
          </p>
          <div data-hubble-notice-actions>
            <button
              data-hubble-button="other"
              data-hubble-key={`load-${label}-again`}
              type="button"
              onClick={() => {
                void onRetry().catch(() => undefined);
              }}
            >
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  }
  if (busy && itemCount === 0) {
    return (
      <div data-hubble-state="loading" role="status">
        <span data-hubble-spinner />
        Reading {label}
      </div>
    );
  }
  if (hasPage && totalCount === 0) {
    return (
      <div data-hubble-state="empty" role="status">
        <h3 data-hubble-state-title>
          {search === null
            ? `No ${label} reported`
            : `No ${label} match '${search}'`}
        </h3>
        {search === null ? (
          <p data-hubble-state-body>
            The router has not reported any {label} yet.
          </p>
        ) : onClearSearch === undefined ? null : (
          <div data-hubble-state-actions>
            <button
              type="button"
              data-hubble-link
              data-hubble-key={`clear-${label}-search`}
              onClick={onClearSearch}
            >
              Clear search
            </button>
          </div>
        )}
      </div>
    );
  }
  return null;
}

/** Hubble's search field: it draws the glass and the clear button, and Escape clears. */
export function RouterSearchField({
  id,
  label,
  onChange,
  placeholder,
  value,
}: {
  /** Stable across redraws, so the caret stays in the field. */
  readonly id: string;
  readonly label: string;
  readonly onChange: (value: string) => void;
  readonly placeholder: string;
  readonly value: string;
}): React.JSX.Element {
  const input = useRef<HTMLInputElement | null>(null);
  // Hubble's clear button follows the field's own input events: say so when the value was
  // set from code, such as by Clear search.
  useEffect(() => {
    const element = input.current;
    if (element !== null && element.value !== value) {
      element.value = value;
      element.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }, [value]);
  return (
    <label data-hubble-field="search" className="router-search-field">
      <input
        ref={input}
        type="text"
        data-hubble-key={`search-${id}`}
        aria-label={label}
        maxLength={MAX_ROUTER_SEARCH_LENGTH}
        placeholder={placeholder}
        defaultValue={value}
        onInput={(event) => {
          const next = sanitizeSearchInput(event.currentTarget.value);
          if (next !== value) onChange(next);
        }}
      />
    </label>
  );
}

/**
 * What a source's row holds. The row itself (its height, hover, selected tint and focus ring)
 * is Hubble's list row, drawn on the element the list wraps this in.
 */
export function SourceRow({
  currentForSelectedDestination,
  destinations,
  routeDelta,
  selected,
  source,
  stagedLabel = "Not sent",
  stagedSource,
}: {
  readonly currentForSelectedDestination: boolean;
  readonly destinations: readonly RouterRouteDeltaEndpoint[];
  readonly routeDelta: SourceRouteDelta | undefined;
  readonly selected: boolean;
  readonly source: RouterSourceEntry;
  /** What the tag says when this source is staged; Salvos says "In salvo". */
  readonly stagedLabel?: string;
  readonly stagedSource: boolean;
}): React.JSX.Element {
  const name = source.label ?? `Source ${String(source.address)}`;
  return (
    <>
      <span data-hubble-swatch />
      <span data-hubble-list-number aria-label={`Source ${String(source.address)}`}>
        {source.address}
      </span>
      <span data-hubble-list-label>{name}</span>
      <span data-hubble-list-trail>
        <SourceDestinationTags
          destinations={destinations}
          routeDelta={routeDelta}
          sourceName={name}
        />
        {currentForSelectedDestination ? (
          <span data-hubble-tag data-tone="healthy">
            Feeds selected destination
          </span>
        ) : null}
        {stagedSource ? (
          <span
            data-hubble-tag
            data-tone={stagedLabel === "Not sent" ? "not-sent" : "neutral"}
          >
            {stagedLabel}
          </span>
        ) : null}
        {selected ? (
          <span className="router-visually-hidden">Selected source</span>
        ) : null}
      </span>
    </>
  );
}

/** The most destination names a source's row names before it counts the rest. */
const SOURCE_ROW_DESTINATIONS = 3;

function SourceDestinationTags({
  destinations,
  routeDelta,
  sourceName,
}: {
  readonly destinations: readonly RouterRouteDeltaEndpoint[];
  readonly routeDelta: SourceRouteDelta | undefined;
  readonly sourceName: string;
}): React.JSX.Element | null {
  const additions = routeDelta?.additions ?? [];
  const removals = routeDelta?.removals ?? [];
  const changed = new Set(
    [...additions, ...removals].map(({ address }) => address),
  );
  const current = destinations.filter(({ address }) => !changed.has(address));
  if (current.length + additions.length + removals.length === 0) return null;
  const names = (list: readonly RouterRouteDeltaEndpoint[]): string =>
    list.length <= SOURCE_ROW_DESTINATIONS
      ? list.map(({ name }) => name).join(", ")
      : `${list
          .slice(0, SOURCE_ROW_DESTINATIONS - 1)
          .map(({ name }) => name)
          .join(", ")} and ${String(list.length - SOURCE_ROW_DESTINATIONS + 1)} more`;
  const every = (list: readonly RouterRouteDeltaEndpoint[]): string =>
    list.map(({ name }) => name).join(", ");
  return (
    <span
      className="router-row-routes"
      aria-label={`Destinations fed by ${sourceName}`}
    >
      {current.length > 0 ? (
        <span
          data-hubble-list-note
          data-hubble-tip={`Feeds ${every(current)}`}
        >
          Feeds {names(current)}
        </span>
      ) : null}
      {removals.length > 0 ? (
        <span
          data-hubble-tag
          data-tone="not-sent"
          data-hubble-tip={`Not sent: stops feeding ${every(removals)}`}
        >
          Leaves {names(removals)}
        </span>
      ) : null}
      {additions.length > 0 ? (
        <span
          data-hubble-tag
          data-tone="not-sent"
          data-hubble-tip={`Not sent: will feed ${every(additions)}`}
        >
          Adds {names(additions)}
        </span>
      ) : null}
    </span>
  );
}

/** What a destination's row holds: its number and name, then what feeds it and what waits. */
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
  /** What the tag says for a staged route; Salvos says "In salvo". */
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
    <>
      <span data-hubble-swatch />
      <span
        data-hubble-list-number
        aria-label={`Destination ${String(destination.address)}`}
        data-testid={`stage-destination-${String(destination.address)}`}
      >
        {destination.address}
      </span>
      <span data-hubble-list-label>{destinationName}</span>
      <span className="router-visually-hidden">
        {draft === undefined
          ? "Not staged"
          : (stagedLabel ?? draftStatusLabel(draft.status))}
        .{" "}
        {stageDisabled
          ? `Routing ${destinationName} with ${selectedSourceName} is unavailable.`
          : `Activate to stage ${destinationName} with ${selectedSourceName}.`}
        {selected ? " Selected destination." : ""}
      </span>
      <span data-hubble-list-trail>
        {/* A lock the router has not reported is not a state of this row: say nothing. */}
        {lockOwner === undefined || lockOwner === null ? null : (
          <span data-hubble-tag data-tone={lockOwner === 0 ? "off" : "attention"}>
            {lockOwner === 0
              ? "Unlocked"
              : lockOwner === 255
                ? "Locked"
                : `Owned · panel ${String(lockOwner - 1)}`}
          </span>
        )}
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
            stagedLabel={stagedLabel}
            visibleLevels={visibleLevels}
          />
        )}
      </span>
    </>
  );
}

/** How a draft's state is said in a tag: its tone in Hubble's words for state. */
function draftTone(
  status: RouterDraftMapping["status"],
): "not-sent" | "attention" | "failure" | "healthy" | "neutral" {
  switch (status) {
    case "staged":
      return "not-sent";
    case "submitting":
    case "pending":
    case "conflict":
    case "unconfirmed":
    case "stale":
      return "attention";
    case "failed":
      return "failure";
    case "confirmed":
      return "healthy";
  }
}

function DestinationRouteDelta({
  draft,
  sourceLabels,
  stagedLabel,
  visibleLevels,
}: {
  readonly draft: RouterDraftMapping;
  readonly sourceLabels: ReadonlyMap<number, string | null>;
  readonly stagedLabel: string | undefined;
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
  const words = `${removedSources
    .map((source) => `${sourceDisplayName(sourceLabels, source)} removed`)
    .join(
      ", ",
    )}${removedSources.length > 0 ? "; " : ""}${sourceDisplayName(sourceLabels, draft.source)} added`;
  return (
    <span className="router-row-routes" aria-label={words}>
      <span data-hubble-list-note aria-hidden="true">
        → {sourceDisplayName(sourceLabels, draft.source)}
      </span>
      <span
        data-hubble-tag
        data-tone={stagedLabel === undefined ? draftTone(draft.status) : "neutral"}
        data-hubble-tip={words}
      >
        {stagedLabel ?? draftStatusLabel(draft.status)}
      </span>
    </span>
  );
}

/** What feeds a destination now, in the row's quieter words. */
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
  const sources =
    summary.kind === "uniform"
      ? sourceDisplayName(sourceLabels, summary.source)
      : summary.kind === "unknown"
        ? noRouteLabel
        : summary.sources
            .map((source) => sourceDisplayName(sourceLabels, source))
            .join(", ");
  return (
    <span
      className="router-row-routes"
      data-state={truthReady ? summary.kind : "stale"}
      aria-label={routeTruthLabel}
      data-hubble-tip={routeTruthLabel}
    >
      <span data-hubble-list-note aria-hidden="true">
        {sources}
      </span>
      {summary.kind === "partial" ? (
        <span data-hubble-tag data-tone="attention">
          {showsLevels
            ? `${String(summary.knownLevels)} of ${String(summary.totalLevels)} levels known`
            : "Not all known"}
        </span>
      ) : null}
      {truthReady ? null : <span data-hubble-tag>Last known</span>}
    </span>
  );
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
  return (
    <section
      className="router-route-tray"
      aria-labelledby="router-route-composer-title"
      data-expanded={drafts.length > 0 ? "true" : "false"}
      data-revision={state.version.revision}
    >
      <div data-hubble-strip="actions">
        <h2 data-hubble-strip-title id="router-route-composer-title">
          Route activity
        </h2>
        <span
          data-hubble-strip-text
          role="status"
          aria-label="Router patch selection"
        >
          {patchGuidance}
        </span>
      </div>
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
  extraRows = [],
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
  /** Rows of the same look after the routes', such as routes Automatic Take could not send. */
  readonly extraRows?: readonly React.ReactNode[];
}): React.JSX.Element | null {
  const noRouteLabel = useContext(NoRouteLabelContext);
  const sectionRef = useRef<HTMLUListElement | null>(null);
  const cardRefs = useRef(new Map<number, HTMLLIElement>());
  const focusAfterUpdateRef = useRef<number | null>(null);

  useLayoutEffect(
    () => () => {
      if (focusAfterUpdateRef.current === null) return;
      focusAfterUpdateRef.current = null;
      document.querySelector<HTMLElement>(".router-action-bar")?.focus();
    },
    [],
  );

  // A row that changed or left takes its buttons with it: focus goes to the row, the list or
  // the staging controls, never nowhere.
  useLayoutEffect(() => {
    const destination = focusAfterUpdateRef.current;
    if (destination === null) return;
    focusAfterUpdateRef.current = null;
    const card = cardRefs.current.get(destination);
    if (card !== undefined) card.focus();
    else if (sectionRef.current !== null) sectionRef.current.focus();
    else document.querySelector<HTMLElement>(".router-action-bar")?.focus();
  }, [pendingRouteReplacement, state.drafts]);

  // Replacing a staged route is asked in Hubble's own dialog.
  const replacing =
    pendingRouteReplacement === null
      ? undefined
      : drafts.find(({ destination }) => destination === pendingRouteReplacement);
  useQuestion(
    replacing === undefined
      ? null
      : {
          title: `Replace the staged route to ${destinationDisplayName(state, replacing.destination)}?`,
          ...(showsLevels
            ? {
                message: `${formatLevelRanges(replacing.levels)} becomes ${formatLevelRanges(selectedLevels)}.`,
              }
            : {}),
          confirmLabel: "Replace route",
        },
    (yes) => {
      if (replacing !== undefined)
        focusAfterUpdateRef.current = replacing.destination;
      if (yes) onConfirmRouteReplacement();
      else onCancelRouteReplacement();
    },
  );

  if (drafts.length === 0 && extraRows.length === 0) return null;
  return (
    <ul
      className="router-staged-list"
      data-hubble-list
      role="list"
      aria-label="Staged routes"
      data-hubble-key="staged-routes"
      ref={sectionRef}
      tabIndex={-1}
    >
      {drafts.map((draft) => {
        const sourceName = sourceDisplayName(sourceLabels, draft.source);
        const destinationName = destinationDisplayName(state, draft.destination);
        const baseline = routeSourceSummary(
          draft.expected.map(({ source }) => source),
          sourceLabels,
          noRouteLabel,
        );
        const current = routeSourceSummary(
          draft.levels.map((level) => sourceAt(state, draft.destination, level)),
          sourceLabels,
          noRouteLabel,
        );
        const activityLabel = draftActivityLabel(draft);
        const targetDetails = draft.targets.map((target) => {
          const currentSource = sourceAt(state, draft.destination, target.level);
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
        const canRestage =
          showsLevels &&
          state.selection.source === draft.source &&
          selectedLevels.length > 0 &&
          draft.status !== "submitting" &&
          draft.status !== "pending";
        const sending =
          draft.status === "submitting" || draft.status === "pending";
        return (
          <li
            key={draft.mappingId}
            className="router-staged-card"
            data-hubble-list-row
            data-state={draft.status}
            aria-label={ticketDescription}
            aria-busy={sending ? "true" : undefined}
            ref={(element) => {
              if (element === null) cardRefs.current.delete(draft.destination);
              else cardRefs.current.set(draft.destination, element);
            }}
            tabIndex={-1}
          >
            <span data-hubble-list-label aria-hidden="true">
              {sourceName} → {destinationName}
            </span>
            <span data-hubble-list-note aria-hidden="true">
              SRC {draft.source} → DST {draft.destination}
              {showsLevels ? ` · ${formatLevelRanges(draft.levels)}` : ""}
            </span>
            <span data-hubble-list-trail>
              {draft.status === "conflict" ? (
                <span data-hubble-list-note className="router-conflict-summary">
                  Expected {baseline} · Now {current}
                </span>
              ) : null}
              {failureReason === null ? null : (
                <span data-hubble-list-note data-tone="failure">
                  {failureReason}
                </span>
              )}
              <span data-hubble-tag data-tone={draftTone(draft.status)}>
                {activityLabel}
              </span>
              {canRestage ? (
                <button
                  type="button"
                  data-hubble-button="quiet"
                  data-hubble-key={`staged-${draft.mappingId}-levels`}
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
                  type="button"
                  data-hubble-button="quiet"
                  data-hubble-key={`staged-${draft.mappingId}-rebase`}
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
                  type="button"
                  data-hubble-button="quiet"
                  data-hubble-key={`staged-${draft.mappingId}-again`}
                  disabled={!mutationsAvailable}
                  data-hubble-tip={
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
              {sending ? null : (
                <button
                  type="button"
                  data-hubble-button="danger"
                  data-icon-only="true"
                  data-hubble-key={`staged-${draft.mappingId}-remove`}
                  aria-label={`Remove staged ${destinationName} route`}
                  data-hubble-tip={`Remove staged ${destinationName} route`}
                  onClick={() => {
                    focusAfterUpdateRef.current = draft.destination;
                    onRemoveMapping(draft.mappingId);
                  }}
                >
                  <Trash2 aria-hidden="true" size={12} />
                </button>
              )}
            </span>
          </li>
        );
      })}
      {extraRows}
    </ul>
  );
}

/** A route Automatic Take sent from the sheet that did not happen: why, Try again, Remove. */
function FailedPickRow({
  available,
  failed,
  onRemove,
  onTryAgain,
  showsLevels,
  sourceLabels,
  state,
}: {
  readonly available: boolean;
  readonly failed: FailedPick;
  readonly onRemove: () => void;
  readonly onTryAgain: () => void;
  readonly showsLevels: boolean;
  readonly sourceLabels: ReadonlyMap<number, string | null>;
  readonly state: RouterState;
}): React.JSX.Element {
  const { pick, reason } = failed;
  const sourceName = sourceDisplayName(sourceLabels, pick.source);
  const destinationName = destinationDisplayName(state, pick.destination);
  return (
    <li
      className="router-staged-card"
      data-hubble-list-row
      data-hubble-key={failed.id}
      data-state="failed"
      aria-label={`${sourceName}, source ${String(pick.source)} to ${destinationName}, destination ${String(pick.destination)}${showsLevels ? `; ${formatLevelRanges(pick.levels)}` : ""}; failed; ${reason}`}
      tabIndex={-1}
    >
      <span data-hubble-list-label aria-hidden="true">
        {sourceName} → {destinationName}
      </span>
      <span data-hubble-list-note aria-hidden="true">
        SRC {pick.source} → DST {pick.destination}
        {showsLevels ? ` · ${formatLevelRanges(pick.levels)}` : ""}
      </span>
      <span data-hubble-list-trail>
        <span data-hubble-list-note data-tone="failure">
          {reason}
        </span>
        <span data-hubble-tag data-tone="failure">
          Failed
        </span>
        <button
          type="button"
          data-hubble-button="quiet"
          data-hubble-key={`${failed.id}-again`}
          disabled={!available}
          data-hubble-tip={
            available
              ? "Send this route again"
              : "Not available until the router is connected"
          }
          aria-label={`Try ${destinationName} route again`}
          onClick={onTryAgain}
        >
          Try again
        </button>
        <button
          type="button"
          data-hubble-button="danger"
          data-icon-only="true"
          data-hubble-key={`${failed.id}-remove`}
          aria-label={`Remove failed ${destinationName} route`}
          data-hubble-tip={`Remove failed ${destinationName} route`}
          onClick={onRemove}
        >
          <Trash2 aria-hidden="true" size={12} />
        </button>
      </span>
    </li>
  );
}

/**
 * "Route: All levels": which levels a pick routes. Patch and Salvos share it. The button is
 * Hubble's picker and the list of levels is Hubble's menu of tick boxes.
 */
export function RouterLevelSelector({
  configuredLevels,
  disabled,
  disabledReason,
  label = "Route",
  onSelectedLevelsChange,
  onToggleLevel,
  selectedLevels,
}: {
  readonly configuredLevels: readonly number[];
  readonly disabled: boolean;
  readonly disabledReason?: string | undefined;
  readonly label?: string;
  readonly onSelectedLevelsChange: (levels: readonly number[]) => void;
  readonly onToggleLevel: (level: number, checked: boolean) => void;
  readonly selectedLevels: readonly number[];
}): React.JSX.Element {
  const button = useRef<HTMLButtonElement | null>(null);
  const allLevelsSelected = numberArraysEqual(configuredLevels, selectedLevels);
  const levelScopeLabel = allLevelsSelected
    ? "All levels"
    : selectedLevels.length === 0
      ? "No levels"
      : formatLevelRanges(selectedLevels);
  // Hubble reads the list again after each tick, before this page has drawn the new choice:
  // keep what was just chosen beside the props.
  const chosen = useRef(selectedLevels);
  chosen.current = selectedLevels;
  useKitMenu(
    button,
    () => [
      {
        id: "all",
        label: "All levels",
        group: "all",
        checked: numberArraysEqual(configuredLevels, chosen.current),
        onSelect: () => {
          const next = numberArraysEqual(configuredLevels, chosen.current)
            ? []
            : configuredLevels;
          chosen.current = next;
          onSelectedLevelsChange(next);
        },
      },
      ...configuredLevels.map((level) => ({
        id: `level-${String(level)}`,
        label: `Level ${String(level)}`,
        group: "levels",
        checked: chosen.current.includes(level),
        onSelect: () => {
          const checked = !chosen.current.includes(level);
          chosen.current = checked
            ? [...new Set([...chosen.current, level])].sort(
                (left, right) => left - right,
              )
            : chosen.current.filter((candidate) => candidate !== level);
          onToggleLevel(level, checked);
        },
      })),
    ],
    "Routing levels",
  );
  return (
    <button
      type="button"
      data-hubble-button="picker"
      data-hubble-key="route-levels"
      ref={button}
      disabled={disabled}
      data-hubble-tip={disabled ? disabledReason : undefined}
    >
      {label}: {levelScopeLabel}
    </button>
  );
}

function RouterActionBar({
  sheet = false,
  failedPicks = 0,
  automaticTake,
  onAutomaticTakeChange,
  batchSource,
  clearStagedOpen,
  configuredLevels,
  counts,
  onClearStagedOpenChange,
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
  /** The Destinations sheet's last line: Clear staged, the count, Automatic Take, Take. */
  readonly sheet?: boolean;
  /** Routes Automatic Take sent from the sheet that did not happen, each in a row above. */
  readonly failedPicks?: number;
  readonly automaticTake: boolean;
  readonly onAutomaticTakeChange: ((enabled: boolean) => void) | undefined;
  readonly batchSource: number | null;
  readonly clearStagedOpen: boolean;
  readonly configuredLevels: readonly number[];
  readonly counts: ReturnType<typeof draftCounts>;
  readonly onClearStagedOpenChange: (open: boolean) => void;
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
  const actionBar = useCallback((element: HTMLElement | null) => {
    actionBarRef.current = element;
    const unpin = pinnedStrip(element);
    return () => {
      unpin?.();
      actionBarRef.current = null;
    };
  }, []);
  const focusAfterMutationRef = useRef(false);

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
  // A window under 760px says "3 staged"; one of 480px or less leaves the count to Take.
  const shortCount = useNarrowWindow(NARROW_STRIP_WIDTH);
  const noCount = useNarrowWindow(NARROW_PAGE_WIDTH);
  const countLabel = shortCount
    ? `${String(counts.mappings)} staged`
    : stagedCountLabel(counts.mappings);
  const selectedSourceName =
    selectedSource === null
      ? null
      : sourceDisplayName(sourceLabels, selectedSource);
  const replacementSourceName =
    replaceSourceCandidate === null
      ? null
      : sourceDisplayName(sourceLabels, replaceSourceCandidate);
  const routesWord = counts.mappings === 1 ? "route" : "routes";

  // Both questions are asked in Hubble's own dialog, which gives focus back to its button.
  useQuestion(
    replaceSourceCandidate === null || replacementSourceName === null
      ? null
      : {
          title: `Replace the staged source with ${replacementSourceName}?`,
          message: `${String(counts.mappings)} ${routesWord} will use ${replacementSourceName}.`,
          confirmLabel: "Replace source",
        },
    (yes) => {
      const source = replaceSourceCandidate;
      onReplaceSourceCandidateChange(null);
      if (yes && source !== null) router.replaceStagedSource(source);
    },
  );
  useQuestion(
    clearStagedOpen
      ? {
          title: `Clear ${pendingDraftLabel(state.drafts)}?`,
          message:
            "Routes already sent to the router stay as the router has them. Their results remain in the Status Log.",
          confirmLabel: "Clear staged",
          danger: true,
        }
      : null,
    (yes) => {
      onClearStagedOpenChange(false);
      if (yes) router.clearStaged();
    },
  );

  const nothingSelected =
    state.selection.source === null && state.selection.destination === null;
  const summary =
    failedPicks > 0 && state.drafts.length === 0
      ? `${failedPicks === 1 ? "A route" : `${String(failedPicks)} routes`} failed. Try again or remove ${failedPicks === 1 ? "it" : "them"}`
      : sheet &&
          automaticTake &&
          state.drafts.length === 0 &&
          unavailableReason === NOTHING_STAGED
        ? "Automatic Take is on · a pick routes at once"
        : takeSummary(countLabel, unavailableReason, state.drafts.length);
  return (
    <footer
      className="router-action-bar"
      data-hubble-strip="actions"
      aria-label="Router staging controls"
      data-hubble-key="staging-controls"
      ref={actionBar}
      tabIndex={-1}
    >
      <div data-hubble-group>
        {sheet ? null : (
          <button
            data-hubble-button="quiet"
            data-hubble-key="clear-selection"
            type="button"
            data-hubble-tip={nothingSelected ? "Nothing is selected" : undefined}
            disabled={nothingSelected}
            onClick={() => {
              focusAfterMutationRef.current = true;
              router.clearSelection();
            }}
          >
            Clear selection
          </button>
        )}
        <button
          type="button"
          data-hubble-button="quiet"
          data-hubble-key="clear-staged"
          data-hubble-tip={
            state.drafts.length === 0
              ? "No routes are staged"
              : truthReady
                ? undefined
                : "Not available until the routes are current"
          }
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
            disabledReason="Not available until the routes are current"
            selectedLevels={selectedLevels}
            onSelectedLevelsChange={onSelectedLevelsChange}
            onToggleLevel={onToggleLevel}
          />
        ) : null}
        {sourceReplacementAvailable && selectedSourceName !== null ? (
          <button
            type="button"
            data-hubble-button="quiet"
            data-hubble-key="replace-staged-source"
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
          >
            Replace staged source with {selectedSourceName}
          </button>
        ) : null}
      </div>

      <span data-hubble-spacer />

      {sheet && noCount ? null : (
        <span
          data-hubble-strip-text
          className="router-take-summary"
          data-tone={
            failedPicks > 0 && state.drafts.length === 0
              ? "failure"
              : state.drafts.length === 0
                ? undefined
                : hasCriticalDraft
                  ? "failure"
                  : // A router that is reconnecting is said in grey here, as installed (owner decision 15).
                  unavailableReason === null || state.transport !== "connected"
                  ? undefined
                  : "attention"
          }
        >
          {summary}
        </span>
      )}
      <div data-hubble-group>
        {onAutomaticTakeChange === undefined ? null : (
          <SettingSwitch
            label="Automatic Take"
            tip="Route each Router page selection at once instead of staging it for Take. Button Matrix buttons keep their own setting."
            checked={automaticTake}
            onChange={onAutomaticTakeChange}
          />
        )}
        <button
          className="router-take-button"
          data-hubble-button="main"
          data-hubble-key="take"
          type="button"
          // Sending is busy, not unavailable: the button keeps its look and says the verb.
          data-busy-verb="Taking"
          aria-busy={taking ? "true" : undefined}
          data-hubble-count={counts.mappings > 0 ? counts.mappings : undefined}
          // Busy says the verb in the name too: a screen reader hears that the take is under way.
          aria-label={`${taking ? "Taking" : "Take"} ${String(counts.mappings)} ${routesWord}`}
          data-hubble-tip={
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
          Take
        </button>
      </div>

      <div className="router-visually-hidden" role="status" aria-live="polite">
        {hasCriticalDraft
          ? ""
          : `Router staging update: ${draftStatusAnnouncement(state.drafts)}`}
      </div>
      {hasCriticalDraft ? (
        <div className="router-visually-hidden" aria-live="assertive">
          {draftStatusAnnouncement(state.drafts)}
        </div>
      ) : null}
    </footer>
  );
}

/** How the router stands, as Hubble's status: a dot Hubble draws, and the words. */
function RouterPhaseStatus({
  state,
  status,
  short = false,
}: {
  readonly state: RouterState | null;
  readonly status: RouterConnection["status"];
  /** A narrow window: the state's words without the revision number. */
  readonly short?: boolean;
}): React.JSX.Element {
  const presentation = routerPhasePresentation(state, status);
  const label = short
    ? presentation.label.replace(/ · rev \d+/u, "")
    : presentation.label;
  return (
    <span
      className="router-phase-status"
      role="status"
      aria-label="Router status"
      data-hubble-own="The router's connection status keeps the installed module's look (owner decision 15): its words and mark in the state's colour, green and still once ready, blue while the stream opens, loads or reconnects. Hubble's status colours a healthy dot only, breathes it, and has no blue."
      data-state={presentation.state}
    >
      <span className="router-status-mark" aria-hidden="true" />
      <span data-hubble-tip={short ? presentation.label : undefined}>
        {label}
      </span>
    </span>
  );
}

/** The router's connection words, as the installed module says them (owner decision 15). */
export function routerPhasePresentation(
  state: RouterState | null,
  status: RouterConnection["status"],
): {
  readonly label: string;
  readonly state:
    | "ready"
    | "warning"
    | "reconnecting"
    | "stale"
    | "failed"
    | "inactive"
    | "loading";
} {
  if (status === "inactive") return { label: "Inactive", state: "inactive" };
  if (status === "connecting")
    return { label: "Opening route stream", state: "loading" };
  if (status === "failed")
    return { label: "Route stream unavailable", state: "failed" };
  if (state === null)
    return { label: "Waiting for route truth", state: "loading" };
  if (connectionPresentationStatus(state.transport) === "reconnecting") {
    if (state.sync === "ready" && !state.resyncRequired) {
      return {
        label: "Routes current · controls reconnecting",
        state: "warning",
      };
    }
    return {
      label: "Reconnecting to Router · route truth stale",
      state: "reconnecting",
    };
  }
  if (state.resyncRequired || state.sync === "synchronizing") {
    return { label: "Synchronizing route truth", state: "loading" };
  }
  if (state.sync === "degraded") {
    return {
      label: `Degraded · rev ${String(state.version.revision)}`,
      state: "failed",
    };
  }
  if (state.sync === "stale") {
    return {
      label: `Stale · rev ${String(state.version.revision)}`,
      state: "stale",
    };
  }
  const labelHealth = state.labels === "ready" ? "" : " · cached labels";
  return {
    label: `Ready · rev ${String(state.version.revision)}${labelHealth}`,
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
      return "Not sent";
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

/**
 * The staging strip's words. With nothing staged they say why Take is unavailable, as the
 * installed module does ("Reconnecting · Take unavailable", owner decision 15).
 */
export function takeSummary(
  countLabel: string,
  unavailableReason: string | null,
  staged: number,
): string {
  if (unavailableReason === null) return countLabel;
  if (staged > 0) return `${countLabel} · ${unavailableReason}`;
  return unavailableReason === NOTHING_STAGED
    ? `${NOTHING_STAGED} · Take unavailable`
    : `${countLabel} · ${unavailableReason} · Take unavailable`;
}

const NOTHING_STAGED = "No routes staged";

function takeUnavailableReason(state: RouterState): string {
  if (state.transport !== "connected")
    return connectionPresentationLabel(state.transport);
  // The installed module's words for routes the router has not confirmed yet (owner decision 15).
  if (state.sync !== "ready" || state.resyncRequired)
    return "Route truth is stale";
  if (state.drafts.length === 0) return NOTHING_STAGED;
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
