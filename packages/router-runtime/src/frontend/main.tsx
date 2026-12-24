import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { failureReason, sentence, showFailure } from "./failure-toast.js";
import { createRoot } from "react-dom/client";
import { attachPage } from "@hubble/module-sdk/page-kit";
import { connectModuleFrontend } from "@hubble/module-sdk/frontend";
import {
  RouterView,
  type RouterPageGuideContext,
  type RouterPageTab,
  type RouterPageView,
} from "./RouterView.js";
import { SalvoModel } from "./salvo-client.js";
import { NamesModel } from "./names-client.js";
import { useRouterState } from "./use-router-state.js";
import { createRouterPageApi } from "./page-client.js";
import {
  ButtonMatrixSettings,
  type ButtonMatrixSettingsBridge,
} from "./ButtonMatrixSettings.js";
import { SettingsView, type SettingsViewBridge } from "./SettingsView.js";
import { PreferenceSaveQueue } from "./preference-save-queue.js";
import { openThroughRestart } from "./restart.js";
import { prepareSheetViewports } from "./sheet-viewport.js";
import { offerRouterZoomSeed } from "./zoom-seed.js";
import { uuid } from "./uuid.js";
import type { ConnectionView } from "./connection-view.js";
import { routerPagePart } from "../page-contract.js";
import {
  readDestinationsLayout,
  type DestinationsLayout,
} from "../destinations-layout.js";
import { matrixLayoutJson, readMatrixLayout } from "../matrix-layout.js";
import { MatrixLayoutSaver } from "./matrix-levels-state.js";
import "./page.css";

// A failure (something the operator asked for that did not happen, and that the page shows
// nowhere else) is Hubble's failure card. A refusal is never one: a value the page or the router
// would not take stays where it was typed, red with its reason, and the view's last line says it
// (the views keep their own; see sheet-refusal.ts). Nothing that only left something unset or
// unremembered raises a toast.
const failed = showFailure;

/** Remembering the open view or tab failed. The view did change, so the page says nothing. */
function notRemembered(what: string, error: unknown): void {
  console.warn(`Router page ${what} wasn't remembered: ${failureReason(error)}`);
}

function RouterPage({
  moduleVersion,
  bridge,
  initial,
  initialAutomaticTake,
  initialTab,
  initialView,
  initialDestinationsLayout,
  part,
  salvosAvailable,
  namesAvailable,
  setupGuide,
}: {
  moduleVersion: string;
  /** The whole client Hubble gave the page: the Settings tab reads and saves settings with it. */
  bridge: SettingsViewBridge;
  initial: ConnectionView;
  initialAutomaticTake: boolean;
  initialTab: RouterPageTab;
  initialView: RouterPageView;
  initialDestinationsLayout: DestinationsLayout;
  /**
   * In a window the sidebar opened for Patch, Spreadsheet or Salvos: that part alone, and
   * nothing about it saved.
   */
  part: RouterPageView | "salvos" | "names" | null;
  /** Ross keeps salvos; other routers have no Salvos tab. */
  salvosAvailable: boolean;
  /** Ross lets a controller rename its sources and destinations. */
  namesAvailable: boolean;
  /** Optional in-module Setup tour component, shown on the full Router page only. */
  setupGuide?: React.ComponentType<RouterPageGuideContext> | undefined;
}) {
  const [connection, setConnection] = useState(initial);
  const [revision, setRevision] = useState("initial");
  const [refreshing, setRefreshing] = useState(false);
  const [automaticTake, setAutomaticTake] = useState(initialAutomaticTake);
  // The Destinations view's Sources lane: shown at once, saved in order, and put back as last
  // saved if a save fails while no newer choice waits.
  const [destinationsLayout, setDestinationsLayout] = useState(
    initialDestinationsLayout,
  );
  const [layoutQueue] = useState(
    () =>
      new PreferenceSaveQueue<DestinationsLayout>(
        initialDestinationsLayout,
        (layout) =>
          bridge.call("set-destinations-layout", {
            sourcesFolded: layout.sourcesFolded,
            keptLevels: [...layout.keptLevels],
          }),
        setDestinationsLayout,
        (reason) =>
          failed(`The Destinations columns weren't saved: ${reason}`),
      ),
  );
  // The saved value is read once per page load; later choices live in the queue.
  const [automaticTakeQueue] = useState(
    () =>
      new PreferenceSaveQueue(
        initialAutomaticTake,
        (enabled) => bridge.call("set-automatic-take", enabled),
        setAutomaticTake,
        (reason) => failed(`Router page Automatic Take wasn't saved: ${reason}`),
      ),
  );
  // A failed save must not pull the operator off the view they just opened. The view did change,
  // so there is nothing to tell them: the reason goes to the console only.
  const viewSaves = useRef<Promise<unknown>>(Promise.resolve());
  const saveView = useCallback(
    (view: RouterPageView) => {
      viewSaves.current = viewSaves.current
        .then(() => bridge.call("set-view", view))
        .catch((error: unknown) => notRemembered("view", error));
    },
    [bridge],
  );
  const saveTab = useCallback(
    (tab: RouterPageTab) => {
      viewSaves.current = viewSaves.current
        .then(() => bridge.call("set-tab", tab))
        .catch((error: unknown) => notRemembered("tab", error));
    },
    [bridge],
  );
  const [salvos] = useState(() =>
    salvosAvailable ? new SalvoModel(bridge, failed) : null,
  );
  const [names] = useState(() =>
    namesAvailable ? new NamesModel(bridge, failed) : null,
  );
  // After a restart the router's names are read again once the new run reaches the router, so
  // a router that does not answer shows the stream's offline state and no names failure.
  const namesAfterRestart = useRef(false);
  const api = useMemo(
    () =>
      createRouterPageApi(
        openThroughRestart(bridge),
        (next, revision, salvoRevision, namesRevision) => {
          setConnection(next);
          if (revision) setRevision(revision);
          salvos?.follow(salvoRevision);
          if (namesAfterRestart.current) {
            if (next.status !== "connected") return;
            namesAfterRestart.current = false;
            if (names?.view().loaded) void names.load();
          }
          names?.follow(namesRevision);
        },
      ),
    [bridge, names, salvos],
  );
  const router = useRouterState(api, true, connection.connectionId, {
    randomUUID: uuid,
    allowUnassigned: connection.type === "ross-ultrix-ogp",
  });
  // The page stays open while the module restarts (after Save and reconnect, or a save in Module
  // Connections) and reads the new run again: salvos and names here, the route stream by itself
  // (restart.ts), or from here if it had given up before the restart.
  const { reconnect, status } = router;
  const streamFailed = useRef(false);
  streamFailed.current = status === "failed";
  useEffect(
    () =>
      bridge.onRestart?.(() => {
        if (streamFailed.current) reconnect();
        void salvos?.load();
        void names?.levels.load();
        namesAfterRestart.current = true;
      }),
    [bridge, names, reconnect, salvos],
  );
  return (
    <main className="router-page">
      <RouterView
        // The Settings tab: the connection (staged behind Save and reconnect) on one side, and
        // what saves at once (this page's Automatic Take, the keys, Button Matrix groups) on the
        // other. After Save and reconnect the page stays open on Settings while Hubble restarts
        // the module, and reads the new run again (above).
        settings={
          part === null
            ? (openTab: (tab: RouterPageTab) => void) => (
                <SettingsView
                  bridge={bridge}
                  connection={connection}
                  automaticTake={automaticTake}
                  onAutomaticTakeChange={(enabled) => {
                    void automaticTakeQueue.set(enabled);
                  }}
                  groupsRevision={revision}
                  onNameLevels={() => {
                    openTab("names");
                  }}
                  failed={failed}
                />
              )
            : null
        }
        destinationsLayout={destinationsLayout}
        onDestinationsLayoutChange={(layout) => {
          void layoutQueue.set(layout);
        }}
        moduleVersion={moduleVersion}
        setupGuide={setupGuide ?? null}
        connections={[connection]}
        selectedConnectionId={connection.connectionId}
        onConnectionChange={() => {}}
        router={router}
        onRouteFailure={failed}
        initialPageView={
          part === "patch" || part === "routes" ? part : initialView
        }
        {...(part === null
          ? {
              onPageViewChange: saveView,
              onTabChange: saveTab,
            }
          : {})}
        showViewTabs={part === null || part === "salvos"}
        salvos={salvos}
        names={names}
        initialTab={
          part === "salvos" || part === "names" ? part : initialTab
        }
        fixedTab={
          part === "salvos" || part === "names"
            ? part
            : part === null
              ? null
              : "routes"
        }
        automaticTake={automaticTake}
        onAutomaticTakeChange={(enabled) => {
          void automaticTakeQueue.set(enabled);
        }}
        refreshingRouterNames={refreshing}
        onRefreshRouterNames={() => {
          setRefreshing(true);
          void bridge
            .call("refresh")
            .catch((error) =>
              failed(
                `Router names weren't refreshed: ${sentence(failureReason(error))} Try Refresh router names again.`,
              ),
            )
            .finally(() => setRefreshing(false));
        }}
      />
    </main>
  );
}

function SettingsPage({ bridge }: { bridge: ButtonMatrixSettingsBridge }) {
  return (
    <main className="button-matrix-settings-page">
      <ButtonMatrixSettings bridge={bridge} failed={failed} />
    </main>
  );
}

// Hubble connects a page once. Try again keeps that connection and asks again from there.
let connection: ReturnType<typeof connectModuleFrontend> | undefined;
let attached: ReturnType<typeof attachPage> | undefined;

/** A whole-page state in Hubble's own form: why there is nothing here. */
function pageState(title: string): HTMLElement {
  const view = document.createElement("div");
  view.className = "router-page-state";
  view.dataset.hubbleState = "empty";
  const heading = document.createElement("h2");
  heading.dataset.hubbleStateTitle = "";
  heading.textContent = title;
  view.append(heading);
  return view;
}

async function start(
  moduleVersion: string,
  setupGuide?: React.ComponentType<RouterPageGuideContext>,
) {
  const element = document.getElementById("root")!;
  connection ??= connectModuleFrontend(window);
  connection.catch(() => {
    connection = undefined;
  });
  const bridge = await connection;
  // Once for the page: focus that survives a redraw, arrow keys in tabs, toolbars and lists,
  // tooltips, and the pieces Hubble mounts (menus, panels, dialogs).
  attached ??= attachPage({ root: document.body });
  await attached;
  if (document.documentElement.dataset.view === "settings") {
    const root = createRoot(element);
    root.render(<SettingsPage bridge={bridge} />);
    window.addEventListener(
      "pagehide",
      () => {
        root.unmount();
        bridge.dispose();
      },
      { once: true },
    );
    return;
  }
  // A window the sidebar opened for one part of the page shows that part alone.
  const part = routerPagePart(bridge.view);
  if (part === "gone") {
    element.replaceChildren(pageState("This part of the Router page is no longer here"));
    window.addEventListener("pagehide", () => bridge.dispose(), { once: true });
    return;
  }
  const settings = (await bridge.call("settings")) as unknown as {
    connection: ConnectionView;
    automaticTake?: boolean;
    view?: RouterPageView;
    tab?: RouterPageTab;
    salvos?: boolean;
    names?: boolean;
    destinations?: unknown;
    matrix?: unknown;
    zoomSeed?: number | null;
  };
  if (
    (part === "salvos" && settings.salvos !== true) ||
    (part === "names" && settings.names !== true)
  ) {
    element.replaceChildren(pageState("This part of the Router page is no longer here"));
    window.addEventListener("pagehide", () => bridge.dispose(), { once: true });
    return;
  }
  prepareSheetViewports();
  // The Router zoom an earlier version saved, given to Hubble for every sheet of the page before
  // any mounts, then taken out of the workspace (zoom-seed.ts). Should that save fail, the old
  // zoom stays for the next opening, which seeds only sheets with no zoom kept by then.
  void offerRouterZoomSeed(settings.zoomSeed, () => {
    void bridge.call("zoom-seeded").catch(() => undefined);
  });
  const root = createRoot(element);
  root.render(
    // The Matrix's Levels panels, Routes' and Salvos', as last left.
    <MatrixLayoutSaver
      initial={readMatrixLayout(settings.matrix)}
      save={(layout) =>
        bridge.call("set-matrix-layout", matrixLayoutJson(layout))
      }
      failed={failed}
    >
      <RouterPage
        moduleVersion={moduleVersion}
        bridge={bridge}
        initial={settings.connection}
        initialAutomaticTake={settings.automaticTake === true}
        initialView={settings.view ?? "patch"}
        initialTab={settings.tab ?? "routes"}
        initialDestinationsLayout={readDestinationsLayout(settings.destinations)}
        part={part}
        salvosAvailable={settings.salvos === true}
        namesAvailable={settings.names === true}
        setupGuide={setupGuide}
      />
    </MatrixLayoutSaver>,
  );
  window.addEventListener(
    "pagehide",
    () => {
      root.unmount();
      bridge.dispose();
    },
    { once: true },
  );
}
/** Starts the Router page. Each router module passes its own version, for the header. */
export function startRouterPage({
  version,
  setupGuide,
}: {
  version: string;
  setupGuide?: React.ComponentType<RouterPageGuideContext>;
}) {
  const open = (): void => {
    void start(version, setupGuide).catch((error: unknown) => {
      // The page could not open: say why, and offer the one thing that can help.
      const element = document.getElementById("root")!;
      const view = document.createElement("div");
      view.className = "router-page-state";
      view.dataset.hubbleState = "failed";
      const notice = document.createElement("div");
      notice.dataset.hubbleNotice = "";
      notice.dataset.tone = "failure";
      notice.setAttribute("role", "alert");
      const heading = document.createElement("strong");
      heading.dataset.hubbleNoticeTitle = "";
      heading.textContent = "Router page could not open";
      const reason = document.createElement("p");
      reason.dataset.hubbleNoticeBody = "";
      reason.textContent = failureReason(error);
      const actions = document.createElement("div");
      actions.dataset.hubbleNoticeActions = "";
      const retry = document.createElement("button");
      retry.type = "button";
      retry.dataset.hubbleButton = "other";
      retry.dataset.hubbleKey = "open-again";
      retry.textContent = "Try again";
      retry.addEventListener("click", () => {
        element.replaceChildren();
        open();
      });
      actions.append(retry);
      notice.append(heading, reason, actions);
      view.append(notice);
      element.replaceChildren(view);
      retry.focus();
    });
  };
  open();
}
