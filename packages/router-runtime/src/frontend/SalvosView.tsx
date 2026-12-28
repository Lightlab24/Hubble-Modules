import { ChevronDown, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { showUndo } from "./failure-toast.js";
import { withoutFullStop } from "./sheet-refusal.js";
import { KitSegmented, KitStepper } from "./kit-controls.js";
import { pinnedStrip } from "./pinned-strip.js";
import {
  levelRangeLabel,
  nextSalvoName,
  salvoIsOnRouter,
  salvoMappings,
  salvoRouterMatch,
  type Salvo,
  type SalvoEdit,
} from "../salvos.js";
import type { SalvoRecallFailure } from "../salvo-recall.js";
import type { RouterOwnSalvo } from "../salvo-page.js";
import {
  DEFAULT_DESTINATIONS_LAYOUT,
  withKeptLevels,
  type DestinationsLayout,
} from "../destinations-layout.js";
import {
  MAX_ROUTER_CACHED_PAGES_PER_RESOURCE,
  sourceAt,
  type RouterState,
} from "./router-state.js";
import type { RouterConnection } from "./use-router-state.js";
import {
  RouterSearchField,
  destinationListModel,
  destinationPageLimit,
  normalizedSearch,
  pageRequestIdentity,
  routeTruthIsReady,
  sourceLabelMap,
  sourceListModel,
  useCoalescedFirstPageReload,
  useRouterPageLoader,
  ROUTER_PAGE_SIZE,
  type RouterPageView,
} from "./RouterView.js";
import { ColumnsMenuButton, KitMenuButton } from "./router-kit-adapter.js";
import {
  useSalvos,
  type SalvoEditOutcome,
  type SalvoModel,
  type SalvoRecallOutcome,
} from "./salvo-client.js";
import { SalvoSheet, type SalvoSheetMode } from "./SalvoSheet.js";
import { MatrixView } from "./MatrixView.js";
import { useMatrixLevels } from "./matrix-levels-state.js";
import {
  columnLevel,
  routesSheetColumns,
  sourcesFold,
} from "./routes-sheet-model.js";
import {
  duplicateSalvoEdit,
  recallFailureCells,
  recallLine,
  salvoLevelName,
  salvoMatrixEdits,
  salvoRecallCount,
  salvoRouteTable,
  salvoRoutesWords,
  sentenceCase,
  setFromOnAirEdits,
} from "./salvo-model.js";
import { levelName, useLevelNames } from "./level-names-client.js";
import type { ConnectionView } from "./connection-view.js";
import { TOUR_SAMPLE_NOTICE, resolveTourSalvosView } from "./tour-mock-data.js";
import { uuid } from "./uuid.js";
import { AlsoOnRouter } from "./AlsoOnRouter.js";
import "./salvos.css";

const SALVO_SHOW_OPTIONS: readonly {
  readonly id: SalvoSheetMode;
  readonly label: string;
}[] = [
  { id: "all", label: "All" },
  { id: "salvo", label: "In salvo" },
];

/** Under this width the salvo list becomes a picker in the toolbar. */
const NARROW_QUERY = "(max-width: 760px)";
/** Under this width the last line keeps Recall and drops its words. */
const TINY_QUERY = "(max-width: 480px)";

/** Which salvo is shown: one of Hubble's, by identity, or one the router keeps, by number. */
type SalvoChoice =
  | { readonly kind: "hubble"; readonly id: string }
  | { readonly kind: "router"; readonly number: number };

/** A Recall that didn't all go: what failed, and why, for the cells and the row over the last line. */
interface RecallFailure {
  /** The salvo it was: "h:<id>" or "r:<number>". */
  readonly key: string;
  readonly failed: readonly SalvoRecallFailure[];
  readonly message: string;
}

/** What the page knows of its router connection: its name and what it has locked. */
export interface SalvoConnection {
  readonly name?: string | null | undefined;
  readonly destinationLocks?:
    | readonly { readonly destination: number; readonly owner: number }[]
    | undefined;
}

/**
 * The Salvos tab. Left, the salvo list: Hubble's salvos, then the router's own (recall only). On
 * the right the salvo as the page's view, Destinations or Matrix, with no switch of its own.
 * Editing a salvo saves at once and never reaches the router: Recall is the only control that
 * does, and the last line names the router and counts what it changes first.
 */
export function SalvosWorkspace({
  connection,
  connectionType,
  destinationsLayout,
  onDestinationsLayoutChange,
  onFailure,
  presentation,
  router,
  salvos,
  showsLevels,
  state,
  tourActive = false,
}: {
  /** The router's name for the last line, and its locked destinations. */
  readonly connection?: SalvoConnection | undefined;
  /** The router brand when available, used to populate brand-accurate tour sample salvos. */
  readonly connectionType?: ConnectionView["type"] | undefined;
  /** The Destinations view's lane fold and kept levels, shared with Routes. */
  readonly destinationsLayout?: DestinationsLayout | undefined;
  readonly onDestinationsLayoutChange?: ((layout: DestinationsLayout) => void) | undefined;
  readonly onFailure: ((message: string) => void) | undefined;
  readonly presentation: RouterPageView;
  readonly router: RouterConnection;
  readonly salvos: SalvoModel;
  readonly showsLevels: boolean;
  readonly state: RouterState;
  /** True while the in-module Setup tour is active; displays read-only sample salvos when empty. */
  readonly tourActive?: boolean | undefined;
}): React.JSX.Element {
  const realView = useSalvos(salvos);
  useEffect(() => {
    void salvos.load();
  }, [salvos]);
  const tourSalvos = useMemo(() => {
    if (!tourActive) {
      return {
        view: realView,
        usingSampleHubble: false,
        usingSampleRouter: false,
      };
    }
    const stubConnection = {
      type: connectionType ?? (showsLevels ? "ross-ultrix-ogp" : "blackmagic-videohub"),
      name: connection?.name ?? "",
    } as ConnectionView;
    return resolveTourSalvosView(stubConnection, state.levels, realView);
  }, [connection?.name, connectionType, realView, showsLevels, state.levels, tourActive]);
  const view = tourSalvos.view;
  const usingSampleHubble = tourSalvos.usingSampleHubble;
  const usingSampleRouter = tourSalvos.usingSampleRouter;
  const narrow = useMediaQuery(NARROW_QUERY);
  const tiny = useMediaQuery(TINY_QUERY);
  const list = view.document.salvos;
  const own = view.router?.salvos ?? [];
  const [chosen, setChosen] = useState<SalvoChoice | null>(null);
  const salvo: Salvo | null =
    chosen?.kind === "router"
      ? null
      : (list.find(({ id }) => id === chosen?.id) ??
        (chosen === null || chosen.kind === "hubble" ? list[0] : undefined) ??
        null);
  const routerSalvo: RouterOwnSalvo | null =
    chosen?.kind === "router"
      ? (own.find(({ number }) => number === chosen.number) ?? null)
      : null;
  const selectedKey =
    routerSalvo !== null
      ? `r:${String(routerSalvo.number)}`
      : salvo !== null
        ? `h:${salvo.id}`
        : null;
  const [renamingId, setRenamingId] = useState<string | null>(null);
  // Every destination first; In salvo narrows to the salvo's own rows.
  const [show, setShow] = useState<SalvoSheetMode>("all");
  const [recalling, setRecalling] = useState(false);
  const [failure, setFailure] = useState<RecallFailure | null>(null);
  const [announcement, setAnnouncement] = useState("");
  // The Destinations view's lanes, shared with Routes when the page gives them.
  const [ownLayout, setOwnLayout] = useState(DEFAULT_DESTINATIONS_LAYOUT);
  const layout = destinationsLayout ?? ownLayout;
  const changeLayout = (next: DestinationsLayout): void => {
    if (onDestinationsLayoutChange === undefined) setOwnLayout(next);
    else onDestinationsLayoutChange(next);
  };

  const configuredLevels = useMemo(
    () => Array.from({ length: Math.max(1, state.levels) }, (_, index) => index + 1),
    [state.levels],
  );
  // Levels to change and the Levels panel's fold as last left (router-view's `matrix`): every
  // level, and open beside the crosspoints (folded in a narrow window, where it would lie over them).
  const {
    ticked: tickedLevels,
    setTicked: setTickedLevels,
    open: levelsPanelOpen,
    setOpen: setLevelsPanelOpen,
  } = useMatrixLevels("salvos", configuredLevels);
  const [armedSource, setArmedSource] = useState<number | null>(null);
  const truthReady = routeTruthIsReady(state);

  // A value the salvos did not take (a name another salvo has, a destination already in the
  // salvo, one more than a limit holds): no toast. It stays where it was typed, and the last line
  // says why until the next change is taken.
  const [refusal, setRefusal] = useState<string | null>(null);
  const refuse = useCallback((reason: string | null): void => {
    setRefusal(reason === null ? null : withoutFullStop(reason));
  }, []);
  const apply = useCallback(
    (edits: readonly SalvoEdit[]): SalvoEditOutcome => {
      if (usingSampleHubble) {
        refuse(TOUR_SAMPLE_NOTICE);
        return { applied: false, refused: TOUR_SAMPLE_NOTICE };
      }
      const outcome = salvos.apply(edits);
      refuse(outcome.applied ? null : outcome.refused);
      return outcome;
    },
    [refuse, salvos, usingSampleHubble],
  );
  const edit = useCallback(
    (edits: readonly SalvoEdit[]): boolean => apply(edits).applied,
    [apply],
  );
  const failed = (message: string): void => onFailure?.(message);

  // Salvos show what every destination has now, so every page loads, as on Destinations.
  const sourceModel = useMemo(() => sourceListModel(state, null), [state]);
  const destinationModel = useMemo(
    () => destinationListModel(state, null, null, []),
    [state],
  );
  useEveryPage(router, state, sourceModel, destinationModel);

  const sourceLabels = useMemo(() => sourceLabelMap(state), [state]);
  const live = useCallback(
    (destination: number, level: number) => sourceAt(state, destination, level),
    [state],
  );
  const locked = useMemo(
    () =>
      new Set(
        (connection?.destinationLocks ?? []).map(({ destination }) => destination),
      ),
    [connection?.destinationLocks],
  );
  const count = useMemo(
    () => (salvo === null ? null : salvoRecallCount(salvo, live, locked)),
    [live, locked, salvo],
  );
  const shownFailure = failure !== null && failure.key === selectedKey ? failure : null;
  const failureCells = useMemo(
    () => recallFailureCells(shownFailure?.failed ?? []),
    [shownFailure],
  );

  const choose = (next: SalvoChoice): void => {
    setChosen(next);
    setArmedSource(null);
    refuse(null);
  };

  const addSalvo = (): void => {
    const id = uuid();
    if (edit([{ type: "add-salvo", salvoId: id, name: nextSalvoName(list) }])) {
      choose({ kind: "hubble", id });
      setRenamingId(id);
      // On Destinations a new salvo starts on its own rows, ready for a count; Matrix keeps
      // every destination so there is something to press.
      if (presentation === "routes") setShow("salvo");
    }
  };
  const deleteSalvo = (target: Salvo): void => {
    const index = list.findIndex(({ id }) => id === target.id);
    const neighbour = list[index + 1] ?? list[index - 1];
    if (edit([{ type: "delete-salvo", salvoId: target.id }])) {
      if (salvo?.id === target.id && neighbour !== undefined)
        choose({ kind: "hubble", id: neighbour.id });
      // What was just taken away is said in Hubble's toast, with Undo (and ⌘Z while it shows).
      showUndo(`${target.name} deleted`, () => {
        edit([{ type: "restore-salvo", salvo: target, index }]);
      });
    }
  };
  const duplicateSalvo = (target: Salvo): void => {
    const copy = duplicateSalvoEdit(list, target, uuid);
    if (edit([copy])) choose({ kind: "hubble", id: copy.salvo.id });
  };
  /** Null once the name box can close; else why the name was not taken, and the box stays. */
  const renameSalvo = (target: Salvo, name: string): string | null => {
    if (name.trim() !== "" && name.trim() !== target.name) {
      const outcome = apply([{ type: "rename-salvo", salvoId: target.id, name }]);
      if (!outcome.applied && outcome.refused !== null) return outcome.refused;
    } else refuse(null);
    setRenamingId(null);
    return null;
  };
  const cancelRename = (): void => {
    setRenamingId(null);
    refuse(null);
  };
  const setRowCount = (target: Salvo, next: number): void => {
    const wanted = Math.max(0, Math.min(256, Math.floor(next)));
    if (wanted === target.rows.length) return;
    const rowIds = Array.from(
      { length: Math.max(0, wanted - target.rows.length) },
      () => uuid(),
    );
    if (
      edit([{ type: "set-row-count", salvoId: target.id, count: wanted, rowIds }]) &&
      wanted < target.rows.length
    ) {
      const removed = target.rows.slice(wanted);
      if (removed.some(({ destination, routes }) => destination !== null || routes.length > 0))
        showUndo(
          `${String(removed.length)} ${removed.length === 1 ? "row" : "rows"} taken out of ${target.name}`,
          () => {
            edit([{ type: "restore-rows", salvoId: target.id, rows: removed, index: wanted }]);
          },
        );
    }
  };
  const setFromOnAir = (target: Salvo): void => {
    const change = setFromOnAirEdits(target, live);
    if (change.edits.length === 0) {
      setAnnouncement(`${target.name} already holds what is on air`);
      return;
    }
    if (edit(change.edits))
      showUndo(
        `${target.name} set from on air on ${String(change.destinations)} ${change.destinations === 1 ? "destination" : "destinations"}`,
        () => {
          edit(change.undo);
        },
      );
  };

  const selectedIsSample =
    (salvo !== null && usingSampleHubble) ||
    (routerSalvo !== null && usingSampleRouter);

  const recall = (): void => {
    if (recalling || selectedIsSample) return;
    const key = selectedKey;
    const name = routerSalvo?.name ?? salvo?.name;
    if (key === null || name === undefined) return;
    const target =
      routerSalvo !== null ? { routerSalvo: routerSalvo.number } : { salvoId: salvo!.id };
    const everyRoute: readonly SalvoRecallFailure[] =
      salvo === null
        ? []
        : salvoMappings(salvo).map((mapping) => ({ ...mapping, reason: "" }));
    setRecalling(true);
    setFailure((current) => (current?.key === key ? null : current));
    void salvos
      .recall(target)
      .then((outcome: SalvoRecallOutcome) => {
        // A failed Recall shows in its routes' cells and one row over the last line, and raises
        // no toast (the owner's rule for a failed Take).
        if (outcome.kind === "error") {
          const reason = sentenceCase(outcome.reason);
          setFailure({
            key,
            failed: everyRoute.map((route) => ({ ...route, reason })),
            message: `${name} wasn't recalled: ${reason}`,
          });
          return;
        }
        if (outcome.message !== null) {
          setFailure({ key, failed: outcome.failed, message: outcome.message });
          return;
        }
        setAnnouncement(
          outcome.skipped.length === 0
            ? `${name} recalled`
            : `${name} recalled; ${String(outcome.skipped.length)} locked ${outcome.skipped.length === 1 ? "destination stays" : "destinations stay"} as it was`,
        );
      })
      .finally(() => setRecalling(false));
  };

  const recallUnavailable =
    selectedIsSample
      ? TOUR_SAMPLE_NOTICE
      : routerSalvo === null && salvo === null
        ? "Select a salvo first"
        : salvo !== null && salvoMappings(salvo).length === 0
          ? "This salvo has no routes"
          : state.transport !== "connected" || !truthReady
            ? "Not available until the router is connected"
            : null;
  const routerName = connection?.name?.trim() || null;
  const lastLine =
    selectedIsSample
      ? `Sample data · ${
          routerSalvo !== null
            ? `${routerSalvo.name} is kept on the router`
            : salvo !== null && count !== null
              ? recallLine({ routerName, salvoName: salvo.name, count })
              : "No salvo selected"
        }`
      : routerSalvo !== null
        ? `${routerName === null ? "" : `${routerName} · `}${routerSalvo.name} is kept on the router`
        : salvo !== null && count !== null
          ? recallLine({ routerName, salvoName: salvo.name, count })
          : "No salvo selected";

  // The salvo's name and how many routes it holds, or, in a narrow window, the picker.
  const title = narrow ? (
    salvo !== null && renamingId === salvo.id ? (
      <SalvoNameInput
        id={salvo.id}
        name={salvo.name}
        onCancel={cancelRename}
        onCommit={(name) => renameSalvo(salvo, name)}
      />
    ) : (
      <SalvoPicker
        list={list}
        own={own}
        ownLabel={view.router?.label ?? null}
        salvo={salvo}
        routerSalvo={routerSalvo}
        loaded={view.loaded}
        onChoose={choose}
        onAdd={addSalvo}
        onRename={() => {
          if (salvo !== null) setRenamingId(salvo.id);
        }}
      />
    )
  ) : (
    <div data-hubble-group className="router-salvo-title">
      <h2 data-hubble-strip-title id="router-salvo-title">
        {routerSalvo?.name ?? salvo?.name ?? "Salvo"}
      </h2>
      <span data-hubble-label>
        {routerSalvo !== null
          ? "On the router"
          : salvo !== null
            ? salvoRoutesWords(salvo)
            : ""}
      </span>
    </div>
  );
  const showControl =
    salvo === null ? null : (
      <KitSegmented
        label="Show"
        options={SALVO_SHOW_OPTIONS}
        value={show}
        onChange={setShow}
      />
    );
  const deleteButton =
    salvo === null ? null : (
      <div data-hubble-group>
        <button
          type="button"
          data-hubble-button="quiet"
          data-hubble-key="duplicate-salvo"
          data-hubble-tip={
            usingSampleHubble
              ? TOUR_SAMPLE_NOTICE
              : list.length >= 256
                ? "256 salvos is the most there can be"
                : `A copy of ${salvo.name}`
          }
          disabled={usingSampleHubble || list.length >= 256}
          onClick={() => duplicateSalvo(salvo)}
        >
          Duplicate
        </button>
        <button
          type="button"
          data-hubble-button="danger"
          data-hubble-key="delete-salvo"
          data-hubble-tip={usingSampleHubble ? TOUR_SAMPLE_NOTICE : undefined}
          disabled={usingSampleHubble}
          onClick={() => deleteSalvo(salvo)}
        >
          Delete salvo
        </button>
      </div>
    );

  const matrixDestinations = useMemo(() => {
    if (show === "all" || salvo === null) return destinationModel.items;
    const inSalvo = new Set(
      salvo.rows.flatMap(({ destination }) => (destination === null ? [] : [destination])),
    );
    return destinationModel.items.filter(({ address }) => inSalvo.has(address));
  }, [destinationModel.items, salvo, show]);
  const matrixRoutes = useMemo(() => salvoRouteTable(salvo), [salvo]);
  const onAir = useMemo(
    () => ({ get: (destination: number) => state.destinations.get(destination)?.routes }),
    [state],
  );
  // Level headings, the Columns menu and the Levels panel follow a rename at once.
  const levelNamesView = useLevelNames();
  const matrixLevels = useMemo(
    () =>
      configuredLevels.map((level) => ({
        level,
        // The Levels panel says a level by name, as on Routes ("Level 3" until named).
        name: showsLevels ? levelName(level) : "Source",
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [configuredLevels, showsLevels, levelNamesView],
  );
  const sheetColumns = useMemo(
    () => routesSheetColumns(state.levels, showsLevels, salvoLevelName),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [showsLevels, state.levels, levelNamesView],
  );

  const main =
    routerSalvo !== null ? (
      <section
        className="router-pane router-salvo-main"
        aria-labelledby="router-salvo-title"
      >
        <div data-hubble-strip="toolbar" role="toolbar" aria-label="Salvo tools">
          {title}
        </div>
        <div className="router-list-frame" data-hubble-region>
          <div data-hubble-state="empty" role="status">
            <h3 data-hubble-state-title>{routerSalvo.name} is kept on the router</h3>
            <p data-hubble-state-body>
              Recall asks the router to run it. Its routes are the router's own, so Hubble can't
              show or change them here.
            </p>
          </div>
        </div>
      </section>
    ) : presentation === "patch" ? (
      <section
        className="router-pane router-salvo-main router-salvo-matrix-pane"
        aria-label={salvo === null ? "Salvo" : `${salvo.name} routes`}
      >
        {salvo === null ? (
          <>
            <div data-hubble-strip="toolbar" role="toolbar" aria-label="Salvo tools">
              {title}
            </div>
            <div className="router-list-frame" data-hubble-region>
              <NoSalvo />
            </div>
          </>
        ) : (
          <div className="router-list-frame router-salvo-matrix-frame" data-hubble-region>
            <MatrixView
              subject="salvo"
              destinations={matrixDestinations}
              sources={sourceModel.items}
              levels={matrixLevels}
              routes={matrixRoutes}
              onAir={onAir}
              staged={NO_STAGED}
              failed={failureCells}
              tickedLevels={tickedLevels}
              armedSource={armedSource}
              editable={!usingSampleHubble}
              lockedReason={usingSampleHubble ? TOUR_SAMPLE_NOTICE : undefined}
              levelsPanelOpen={levelsPanelOpen}
              onPress={(press) => {
                setArmedSource(press.source);
                const edits = salvoMatrixEdits({
                  salvo,
                  destination: press.destination,
                  source: press.source,
                  levels: showsLevels ? tickedLevels : configuredLevels.slice(0, 1),
                  newRowId: uuid(),
                });
                if (edits.length > 0) edit(edits);
              }}
              onTickedLevelsChange={setTickedLevels}
              onLevelsPanelOpenChange={setLevelsPanelOpen}
              onError={failed}
              onRefusal={refuse}
              toolbarStart={
                <>
                  {title}
                  <div data-hubble-group>{showControl}</div>
                </>
              }
              toolbarEnd={deleteButton}
              sheetName="salvo-matrix"
            />
          </div>
        )}
      </section>
    ) : (
      <SalvoDestinationsPane
        columns={sheetColumns}
        destinations={destinationModel.items}
        edit={apply}
        onRefusal={refuse}
        failures={failureCells}
        layout={layout}
        live={live}
        liveRevision={state}
        locked={locked}
        compact={tiny}
        onFailure={failed}
        onLayoutChange={changeLayout}
        onRowCount={setRowCount}
        salvo={salvo}
        show={show}
        sourceLabels={sourceLabels}
        sources={sourceModel.items}
        title={title}
        showControl={showControl}
        deleteButton={deleteButton}
      />
    );

  return (
    <div
      className="router-workspace router-salvo-workspace"
      data-view={presentation === "patch" ? "matrix" : "destinations"}
      data-narrow={narrow ? "" : undefined}
    >
      {narrow ? null : (
        <SalvoListPane
          current={live}
          list={list}
          own={own}
          ownLabel={view.router?.label ?? null}
          loaded={view.loaded}
          readOnlySample={usingSampleHubble}
          renamingId={renamingId}
          selectedKey={selectedKey}
          onAdd={addSalvo}
          onDelete={deleteSalvo}
          onRename={renameSalvo}
          onRenameStart={(id) => {
            if (!usingSampleHubble) setRenamingId(id);
          }}
          onRenameCancel={cancelRename}
          onSelect={choose}
        />
      )}
      {main}
      {shownFailure === null ? null : (
        <section className="router-failed-rows" aria-label="Recall that needs a look">
          <RecallFailedRow
            failure={shownFailure}
            available={recallUnavailable === null}
            showsLevels={showsLevels}
            onTryAgain={recall}
            onDismiss={() => setFailure(null)}
          />
        </section>
      )}
      <footer
        ref={pinnedStrip}
        className="router-action-bar"
        data-hubble-strip="actions"
        aria-label="Salvo controls"
      >
        <div data-hubble-group>
          {routerSalvo === null ? (
            <button
              type="button"
              data-hubble-button="quiet"
              data-hubble-key="salvo-set-from-on-air"
              data-hubble-tip={
                usingSampleHubble
                  ? TOUR_SAMPLE_NOTICE
                  : salvo === null
                    ? "Select a salvo first"
                    : salvoMappings(salvo).length === 0
                      ? "This salvo has no routes yet"
                      : !truthReady
                        ? "Not available until the router is connected"
                        : `Every level ${salvo.name} holds takes what is on air there now`
              }
              disabled={
                usingSampleHubble ||
                salvo === null ||
                salvoMappings(salvo).length === 0 ||
                !truthReady
              }
              onClick={() => {
                if (!usingSampleHubble && salvo !== null) setFromOnAir(salvo);
              }}
            >
              Set from on air
            </button>
          ) : null}
          {routerSalvo === null && salvo !== null && view.router?.keeps === true ? (
            <AlsoOnRouter
              compact={narrow}
              document={view.document}
              edit={edit}
              onAnnounce={setAnnouncement}
              onFailure={failed}
              own={own}
              routerName={routerName ?? "the router"}
              salvo={salvo}
              store={(salvoId, number) =>
                usingSampleHubble || usingSampleRouter
                  ? Promise.resolve(TOUR_SAMPLE_NOTICE)
                  : salvos.store(salvoId, number)
              }
              unavailable={
                usingSampleHubble || usingSampleRouter
                  ? TOUR_SAMPLE_NOTICE
                  : state.transport !== "connected" || !truthReady
                    ? "Not available until the router is connected"
                    : null
              }
            />
          ) : null}
        </div>
        <span data-hubble-spacer />
        {tiny ? null : (
          <span
            data-hubble-strip-text
            className="router-take-summary"
            data-tone={shownFailure === null && refusal === null ? undefined : "failure"}
            role={refusal === null ? undefined : "status"}
          >
            {refusal ?? lastLine}
          </span>
        )}
        <button
          className="router-take-button"
          data-hubble-button="main"
          data-hubble-key="salvo-recall"
          type="button"
          // Busy, not unavailable: the button keeps its look while the salvo goes out.
          data-busy-verb="Recalling"
          aria-busy={recalling ? "true" : undefined}
          data-hubble-count={
            salvo !== null && count !== null && count.changes > 0 ? count.changes : undefined
          }
          aria-label={
            salvo !== null && count !== null
              ? `${recalling ? "Recalling" : "Recall"} ${salvo.name}, ${String(count.changes)} ${count.changes === 1 ? "change" : "changes"}`
              : routerSalvo !== null
                ? `${recalling ? "Recalling" : "Recall"} ${routerSalvo.name} on the router`
                : undefined
          }
          data-hubble-tip={recalling ? undefined : (recallUnavailable ?? undefined)}
          disabled={!recalling && recallUnavailable !== null}
          onClick={recall}
        >
          Recall
        </button>
        <div className="router-visually-hidden" role="status" aria-live="polite">
          {announcement}
        </div>
      </footer>
    </div>
  );
}

const NO_STAGED = new Map();

function NoSalvo(): React.JSX.Element {
  return (
    <div data-hubble-state="empty" role="status">
      <h3 data-hubble-state-title>No salvo yet</h3>
      <p data-hubble-state-body>Make a new salvo to start.</p>
    </div>
  );
}

/** Loads every source and destination page, so a salvo shows what every destination has now. */
function useEveryPage(
  router: RouterConnection,
  state: RouterState,
  sourceModel: ReturnType<typeof sourceListModel>,
  destinationModel: ReturnType<typeof destinationListModel>,
): void {
  const requestSource = useCallback(
    (afterAddress: number | null): Promise<void> =>
      router.loadSourcePage({ afterAddress, limit: ROUTER_PAGE_SIZE, search: null }),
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
  const destinationRequestIdentity = pageRequestIdentity(state, "destinations", {
    levels: [],
    search: null,
    source: null,
  });
  const sourceLoader = useRouterPageLoader(sourceRequestIdentity, requestSource);
  const destinationLoader = useRouterPageLoader(destinationRequestIdentity, requestDestination);
  useCoalescedFirstPageReload(state.pageReloads.sources, sourceRequestIdentity, sourceLoader.loadPage);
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
    if (loadMoreSources) void loadSourcePage(sourceModel.nextAfterAddress).catch(() => undefined);
  }, [loadMoreSources, loadSourcePage, sourceModel.nextAfterAddress]);
  useEffect(() => {
    if (loadMoreDestinations)
      void loadDestinationPage(destinationModel.nextAfterAddress).catch(() => undefined);
  }, [destinationModel.nextAfterAddress, loadDestinationPage, loadMoreDestinations]);
}

/** Whether a media query matches the page's window now. */
function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia(query).matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(query);
    const changed = (): void => setMatches(media.matches);
    changed();
    media.addEventListener("change", changed);
    return () => media.removeEventListener("change", changed);
  }, [query]);
  return matches;
}

/** The salvo as the Destinations view: its toolbar, then the two lanes. */
function SalvoDestinationsPane({
  columns,
  deleteButton,
  destinations,
  edit,
  failures,
  layout,
  live,
  liveRevision,
  locked,
  compact,
  onFailure,
  onRefusal,
  onLayoutChange,
  onRowCount,
  salvo,
  show,
  showControl,
  sourceLabels,
  sources,
  title,
}: {
  readonly columns: ReturnType<typeof routesSheetColumns>;
  readonly deleteButton: React.ReactNode;
  readonly destinations: ReturnType<typeof destinationListModel>["items"];
  readonly edit: (edits: readonly SalvoEdit[]) => SalvoEditOutcome;
  readonly failures: ReturnType<typeof recallFailureCells>;
  readonly layout: DestinationsLayout;
  readonly live: (destination: number, level: number) => number | null;
  readonly liveRevision: unknown;
  readonly locked: ReadonlySet<number>;
  readonly compact: boolean;
  readonly onFailure: (message: string) => void;
  readonly onRefusal: (reason: string | null) => void;
  readonly onLayoutChange: (layout: DestinationsLayout) => void;
  readonly onRowCount: (salvo: Salvo, count: number) => void;
  readonly salvo: Salvo | null;
  readonly show: SalvoSheetMode;
  readonly showControl: React.ReactNode;
  readonly sourceLabels: ReadonlyMap<number, string | null>;
  readonly sources: ReturnType<typeof sourceListModel>["items"];
  readonly title: React.ReactNode;
}): React.JSX.Element {
  const [searchInput, setSearchInput] = useState("");
  const search = normalizedSearch(searchInput);
  const zoomSlot = useRef<HTMLSpanElement | null>(null);
  return (
    <section
      className="router-pane router-sheet-pane router-destinations-pane router-salvo-main"
      aria-label={salvo === null ? "Salvo" : `${salvo.name} routes`}
    >
      <div data-hubble-strip="toolbar" role="toolbar" aria-label="Salvo sheet tools">
        {title}
        {salvo === null ? null : <div data-hubble-group>{showControl}</div>}
        {salvo === null ? null : (
          <RouterSearchField
            id="salvo-sheet"
            label="Search destinations"
            placeholder="Search destinations"
            value={searchInput}
            onChange={setSearchInput}
          />
        )}
        <span data-hubble-spacer />
        {show === "salvo" && salvo !== null ? (
          <div data-hubble-group>
            <KitStepper
              label="Destinations"
              min={0}
              max={256}
              value={salvo.rows.length}
              onChange={(next) => onRowCount(salvo, next)}
            />
          </div>
        ) : null}
        {salvo !== null && sourcesFold(columns) ? (
          // Which levels the folded In salvo lane keeps beside All: the same as Routes.
          <ColumnsMenuButton
            keyName="salvo-sheet-columns"
            columns={() =>
              columns.flatMap((column) =>
                columnLevel(column) === null ? [] : [{ id: column.id, label: column.label }],
              )
            }
            kept={() => layout.keptLevels.map((level) => `level:${String(level)}`)}
            onChange={(kept) => {
              onLayoutChange(
                withKeptLevels(
                  layout,
                  kept.flatMap((id) => {
                    const level = /^level:(\d+)$/u.exec(id)?.[1];
                    return level === undefined ? [] : [Number(level)];
                  }),
                ),
              );
            }}
            onError={(message) => onFailure(`Columns weren't changed: ${message}`)}
          />
        ) : null}
        {/* Hubble draws the sheet's zoom control here. */}
        {salvo !== null ? <span ref={zoomSlot} /> : null}
        {deleteButton}
      </div>
      <div className="router-list-frame" data-hubble-region>
        {salvo === null ? (
          <NoSalvo />
        ) : (
          <SalvoSheet
            columns={columns}
            layout={layout}
            onLayoutChange={onLayoutChange}
            destinations={destinations}
            edit={edit}
            mode={show}
            salvo={salvo}
            search={search}
            sourceLabels={sourceLabels}
            sources={sources}
            live={live}
            liveRevision={liveRevision}
            locked={locked}
            failures={failures}
            compact={compact}
            onError={onFailure}
            onRefusal={onRefusal}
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
    </section>
  );
}

/** A Recall that didn't all go: one row over the last line, with why and Try again. */
function RecallFailedRow({
  available,
  failure,
  onDismiss,
  onTryAgain,
  showsLevels,
}: {
  readonly available: boolean;
  readonly failure: RecallFailure;
  readonly onDismiss: () => void;
  readonly onTryAgain: () => void;
  readonly showsLevels: boolean;
}): React.JSX.Element {
  const split = failure.message.indexOf(": ");
  const headline = split === -1 ? failure.message : failure.message.slice(0, split);
  const reason = split === -1 ? "" : sentenceCase(failure.message.slice(split + 2));
  const destinations = [...new Set(failure.failed.map(({ destination }) => destination))];
  const levels = [...new Set(failure.failed.flatMap(({ levels }) => levels))];
  const where =
    destinations.length === 0
      ? ""
      : `${destinations.length === 1 ? "DST" : "DSTs"} ${destinations.slice(0, 6).join(", ")}${destinations.length > 6 ? "…" : ""}${showsLevels && levels.length > 0 ? ` · ${levelRangeLabel(levels)}` : ""}`;
  return (
    <ul className="router-staged-list" data-hubble-list role="list" aria-label="Recall failed">
      <li
        className="router-staged-card"
        data-hubble-list-row
        data-hubble-key="salvo-recall-failed"
        data-state="failed"
        aria-label={`${headline}${reason === "" ? "" : `; ${reason}`}`}
        tabIndex={-1}
      >
        <span data-hubble-list-label aria-hidden="true">
          {headline}
        </span>
        {where === "" ? null : (
          <span data-hubble-list-note aria-hidden="true">
            {where}
          </span>
        )}
        <span data-hubble-list-trail>
          {reason === "" ? null : (
            <span data-hubble-list-note data-tone="failure">
              {reason}
            </span>
          )}
          <span data-hubble-tag data-tone="failure">
            Failed
          </span>
          <button
            type="button"
            data-hubble-button="quiet"
            data-hubble-key="salvo-recall-again"
            disabled={!available}
            data-hubble-tip={
              available ? "Recall the salvo again" : "Not available until the router is connected"
            }
            onClick={onTryAgain}
          >
            Try again
          </button>
          <button
            type="button"
            data-hubble-button="quiet"
            data-icon-only="true"
            data-hubble-key="salvo-recall-dismiss"
            aria-label="Dismiss the failed Recall"
            data-hubble-tip="Dismiss"
            onClick={onDismiss}
          >
            <X aria-hidden="true" size={12} />
          </button>
        </span>
      </li>
    </ul>
  );
}

/**
 * In a narrow window: the salvo list as a picker in the toolbar, with New salvo and Rename. Its
 * menu has Hubble's search field as its first row (the kit's `search`, Hubble 57613c9e), as the
 * list has one at every width: what is typed narrows the menu to the salvos whose name holds it,
 * Hubble's and the router's own (a router salvo by its number too, `searchText`), the same match
 * as the list's search; New salvo and Rename stay at the end (`alwaysShown`). The keyboard is in
 * the field when the menu opens; Down moves to the first match, Enter in the field picks it.
 */
function SalvoPicker({
  list,
  loaded,
  onAdd,
  onChoose,
  onRename,
  own,
  ownLabel,
  routerSalvo,
  salvo,
}: {
  readonly list: readonly Salvo[];
  readonly loaded: boolean;
  readonly onAdd: () => void;
  readonly onChoose: (choice: SalvoChoice) => void;
  readonly onRename: () => void;
  readonly own: readonly RouterOwnSalvo[];
  readonly ownLabel: string | null;
  readonly routerSalvo: RouterOwnSalvo | null;
  readonly salvo: Salvo | null;
}): React.JSX.Element {
  return (
    <div data-hubble-group className="router-salvo-picker">
      <KitMenuButton
        label="Salvo"
        keyName="salvo-picker"
        search={{ label: "Search salvos" }}
        groupLabels={{
          hubble: "In Hubble",
          ...(ownLabel === null ? {} : { router: `On the router · ${ownLabel}` }),
        }}
        items={() => [
          ...list.map((item) => ({
            id: `h:${item.id}`,
            label: item.name,
            group: "hubble",
            note: item.id === salvo?.id ? `Shown · ${salvoRoutesWords(item)}` : salvoRoutesWords(item),
            onSelect: () => onChoose({ kind: "hubble", id: item.id }),
          })),
          ...own.map((item) => ({
            id: `r:${String(item.number)}`,
            label: `${String(item.number)} ${item.name}`,
            searchText: String(item.number),
            group: "router",
            note: item.number === routerSalvo?.number ? "Shown · Recall only" : "Recall only",
            onSelect: () => onChoose({ kind: "router", number: item.number }),
          })),
          {
            id: "new",
            label: "New salvo",
            group: "actions",
            alwaysShown: true,
            ...(loaded && list.length < 256
              ? {}
              : { disabledReason: loaded ? "256 salvos is the most there can be" : "Salvos are loading" }),
            onSelect: onAdd,
          },
          {
            id: "rename",
            label: salvo === null ? "Rename" : `Rename ${salvo.name}`,
            group: "actions",
            alwaysShown: true,
            ...(salvo === null ? { disabledReason: "Select one of Hubble's salvos first" } : {}),
            onSelect: onRename,
          },
        ]}
      >
        <span className="router-salvo-picker-name" id="router-salvo-title">
          {routerSalvo?.name ?? salvo?.name ?? "Salvos"}
        </span>
        <ChevronDown aria-hidden="true" size={13} strokeWidth={1.8} />
      </KitMenuButton>
    </div>
  );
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
  own,
  ownLabel,
  readOnlySample = false,
  renamingId,
  selectedKey,
}: {
  readonly current: (destination: number, level: number) => number | null;
  readonly list: readonly Salvo[];
  readonly loaded: boolean;
  readonly onAdd: () => void;
  readonly onDelete: (salvo: Salvo) => void;
  readonly onRename: (salvo: Salvo, name: string) => string | null;
  readonly onRenameCancel: () => void;
  readonly onRenameStart: (id: string) => void;
  readonly onSelect: (choice: SalvoChoice) => void;
  readonly own: readonly RouterOwnSalvo[];
  readonly ownLabel: string | null;
  readonly readOnlySample?: boolean;
  readonly renamingId: string | null;
  readonly selectedKey: string | null;
}): React.JSX.Element {
  const [searchInput, setSearchInput] = useState("");
  const search = normalizedSearch(searchInput);
  const matches = (name: string): boolean =>
    search === null || name.normalize("NFKC").toLocaleLowerCase("en-US").includes(search);
  const shown = list.filter(({ name }) => matches(name));
  const shownOwn = own.filter(
    ({ number, name }) => matches(name) || (search !== null && String(number).includes(search)),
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
      rowRefs.current.get(`h:${previous}`)?.focus();
  }, [renamingId]);
  const keyed = (key: string) => (element: HTMLLIElement | null) => {
    if (element === null) rowRefs.current.delete(key);
    else rowRefs.current.set(key, element);
  };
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
          <span data-hubble-label>{list.length + own.length}</span>
        </div>
        <span data-hubble-spacer />
        <button
          data-hubble-button="other"
          data-hubble-key="add-salvo"
          type="button"
          data-hubble-tip={
            readOnlySample
              ? TOUR_SAMPLE_NOTICE
              : list.length >= 256
                ? "256 salvos is the most there can be"
                : undefined
          }
          disabled={readOnlySample || !loaded || list.length >= 256}
          onClick={onAdd}
        >
          New salvo
        </button>
      </div>
      <div className="router-salvo-search">
        <RouterSearchField
          id="salvos"
          label="Search salvos"
          placeholder="Search salvos"
          value={searchInput}
          onChange={setSearchInput}
        />
      </div>
      <div className="router-list-frame" data-hubble-region>
        <ul
          className="router-salvo-list"
          data-hubble-list
          data-hubble-region-content
          role="listbox"
          aria-label="Salvos"
        >
          {shown.length > 0 && own.length > 0 ? (
            <li role="presentation" data-hubble-list-heading>
              In Hubble
            </li>
          ) : null}
          {shown.map((salvo) => {
            const key = `h:${salvo.id}`;
            const match = salvoRouterMatch(salvo, current);
            const live = salvoIsOnRouter(match);
            const selected = key === selectedKey;
            return (
              <li
                key={salvo.id}
                role="option"
                aria-selected={selected}
                data-hubble-list-row
                data-hubble-key={`salvo-${salvo.id}`}
                data-hubble-tip="Double-click or press Enter to rename"
                ref={keyed(key)}
                onKeyDown={(event) => {
                  // Keys typed in the name field are its own.
                  if (event.target !== event.currentTarget) return;
                  const index = shown.findIndex(({ id }) => id === salvo.id);
                  if (event.key === "Enter" || event.key === "F2") {
                    event.preventDefault();
                    onSelect({ kind: "hubble", id: salvo.id });
                    onRenameStart(salvo.id);
                  } else if (event.key === "Delete" || event.key === "Backspace") {
                    event.preventDefault();
                    const neighbour = shown[index + 1] ?? shown[index - 1];
                    onDelete(salvo);
                    if (neighbour !== undefined) {
                      onSelect({ kind: "hubble", id: neighbour.id });
                      rowRefs.current.get(`h:${neighbour.id}`)?.focus();
                    }
                  }
                }}
                // Selection follows focus: Hubble's arrow keys, Home and End move focus, and the
                // sheet shows the salvo they reach, so Delete and Enter act on the salvo shown.
                onFocus={(event) => {
                  if (event.target === event.currentTarget && !selected)
                    onSelect({ kind: "hubble", id: salvo.id });
                }}
                onClick={() => onSelect({ kind: "hubble", id: salvo.id })}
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
                  {live ? (
                    <span data-hubble-tag data-tone="healthy">
                      On router
                    </span>
                  ) : match.onRouter > 0 ? (
                    <span data-hubble-tag>
                      {String(match.onRouter)} of {String(match.total)} on router
                    </span>
                  ) : null}
                  <span data-hubble-list-note>{salvoRoutesWords(salvo)}</span>
                </span>
              </li>
            );
          })}
          {shownOwn.length > 0 ? (
            <li role="presentation" data-hubble-list-heading>
              On the router{ownLabel === null ? "" : ` · ${ownLabel}`}
            </li>
          ) : null}
          {shownOwn.map((item) => {
            const key = `r:${String(item.number)}`;
            const selected = key === selectedKey;
            return (
              <li
                key={key}
                role="option"
                aria-selected={selected}
                aria-description="Kept on the router: Recall only"
                data-hubble-list-row
                data-hubble-key={`router-salvo-${String(item.number)}`}
                ref={keyed(key)}
                onFocus={(event) => {
                  if (event.target === event.currentTarget && !selected)
                    onSelect({ kind: "router", number: item.number });
                }}
                onClick={() => onSelect({ kind: "router", number: item.number })}
              >
                <span data-hubble-swatch />
                <span data-hubble-list-number>{item.number}</span>
                <span data-hubble-list-label>{item.name}</span>
                <span data-hubble-list-trail>
                  <span data-hubble-list-note>Recall only</span>
                </span>
              </li>
            );
          })}
        </ul>
        {loaded && list.length === 0 && own.length === 0 ? (
          <div data-hubble-state="empty" role="status">
            <h3 data-hubble-state-title>No salvos yet</h3>
            <p data-hubble-state-body>
              A salvo is a set of routes recalled together. Make a new one to start.
            </p>
          </div>
        ) : null}
        {loaded && list.length + own.length > 0 && shown.length + shownOwn.length === 0 ? (
          <div data-hubble-state="empty" role="status">
            <h3 data-hubble-state-title>No salvos match '{searchInput.trim()}'</h3>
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
  /** Null when the name was taken (or left as it was); else why not, and the box stays open. */
  readonly onCommit: (name: string) => string | null;
}): React.JSX.Element {
  const [draft, setDraft] = useState(name);
  const done = useRef(false);
  // A name another salvo has: the box stays open with what was typed, red, and says why under
  // the pointer and on the last line. No toast.
  const [refusal, setRefusal] = useState<string | null>(null);
  const commit = (): void => {
    const reason = onCommit(draft);
    done.current = reason === null;
    setRefusal(reason);
  };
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
      aria-invalid={refusal === null ? undefined : "true"}
      data-hubble-tip={refusal ?? undefined}
      value={draft}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onChange={(event) => {
        setRefusal(null);
        setDraft(event.currentTarget.value);
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") commit();
        else if (event.key === "Escape") {
          done.current = true;
          onCancel();
        }
      }}
      onBlur={() => {
        if (!done.current) commit();
      }}
    />
  );
}
