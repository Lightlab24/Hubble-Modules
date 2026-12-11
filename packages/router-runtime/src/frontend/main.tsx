import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { failureReason, sentence, showFailure } from "./failure-toast.js";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { attachPage, mountSidePanel } from "@hubble/module-sdk/page-kit";
import { connectModuleFrontend } from "@hubble/module-sdk/frontend";
import {
  RouterView,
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
import { PreferenceSaveQueue } from "./preference-save-queue.js";
import { uuid } from "./uuid.js";
import type { ConnectionView } from "./connection-view.js";
import { routerPagePart } from "../page-contract.js";
import "./page.css";

// Every failure on these pages is shown in Hubble's own toast.
const failed = showFailure;

function RouterPage({
  moduleVersion,
  bridge,
  initial,
  initialAutomaticTake,
  initialTab,
  initialView,
  initialZoom,
  part,
  salvosAvailable,
  namesAvailable,
}: {
  moduleVersion: string;
  bridge: ButtonMatrixSettingsBridge;
  initial: ConnectionView;
  initialAutomaticTake: boolean;
  initialTab: RouterPageTab;
  initialView: RouterPageView;
  /** The saved Router zoom, in percent. */
  initialZoom: number;
  /**
   * In a window the sidebar opened for Patch, Spreadsheet or Salvos: that part alone, and
   * nothing about it saved.
   */
  part: RouterPageView | "salvos" | "names" | null;
  /** Ross keeps salvos; other routers have no Salvos tab. */
  salvosAvailable: boolean;
  /** Ross lets a controller rename its sources and destinations. */
  namesAvailable: boolean;
}) {
  const [connection, setConnection] = useState(initial);
  const [revision, setRevision] = useState("initial");
  const [refreshing, setRefreshing] = useState(false);
  // The Button Matrix groups open in Hubble's side panel, over the page's right edge.
  const pageElement = useRef<HTMLElement | null>(null);
  const groupsOpener = useRef<HTMLButtonElement | null>(null);
  const [groupsBody] = useState(() => {
    const body = document.createElement("div");
    body.className = "router-groups";
    return body;
  });
  useEffect(() => {
    const root = pageElement.current;
    const opener = groupsOpener.current;
    if (part !== null || root === null || opener === null) return;
    const panel = mountSidePanel({
      root,
      title: "Button Matrix: Automatic Take and groups",
      body: groupsBody,
      opener,
    });
    return () => panel.dispose();
  }, [groupsBody, part]);
  const [automaticTake, setAutomaticTake] = useState(initialAutomaticTake);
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
  // A failed save must not pull the operator off the view they just opened, so
  // it only explains that this choice won't be remembered.
  const viewSaves = useRef<Promise<unknown>>(Promise.resolve());
  const saveView = useCallback(
    (view: RouterPageView) => {
      viewSaves.current = viewSaves.current
        .then(() => bridge.call("set-view", view))
        .catch((error) =>
          failed(`Router page view wasn't saved: ${failureReason(error)}`),
        );
    },
    [bridge],
  );
  // Zoom is how the page looks, not what it does: a failed save keeps the zoom shown and says
  // it won't be remembered. Saves go in order, so the last choice is the one kept.
  const zoomSaves = useRef<Promise<unknown>>(Promise.resolve());
  const saveZoom = useCallback(
    (zoom: number) => {
      zoomSaves.current = zoomSaves.current
        .then(() => bridge.call("set-zoom", zoom))
        .catch((error) =>
          failed(`Router page zoom wasn't saved: ${failureReason(error)}`),
        );
    },
    [bridge],
  );
  const saveTab = useCallback(
    (tab: RouterPageTab) => {
      viewSaves.current = viewSaves.current
        .then(() => bridge.call("set-tab", tab))
        .catch((error) =>
          failed(`Router page tab wasn't saved: ${failureReason(error)}`),
        );
    },
    [bridge],
  );
  const [salvos] = useState(() =>
    salvosAvailable ? new SalvoModel(bridge, failed) : null,
  );
  const [names] = useState(() =>
    namesAvailable ? new NamesModel(bridge, failed) : null,
  );
  const api = useMemo(
    () =>
      createRouterPageApi(
        bridge,
        (next, revision, salvoRevision, namesRevision) => {
          setConnection(next);
          if (revision) setRevision(revision);
          salvos?.follow(salvoRevision);
          names?.follow(namesRevision);
        },
      ),
    [bridge, names, salvos],
  );
  const router = useRouterState(api, true, connection.connectionId, {
    randomUUID: uuid,
    allowUnassigned: connection.type === "ross-ultrix-ogp",
  });
  return (
    <main className="router-page" ref={pageElement}>
      {part === null
        ? createPortal(
            <ButtonMatrixSettings
              bridge={bridge}
              revision={revision}
              failed={failed}
            />,
            groupsBody,
          )
        : null}
      <RouterView
        headerActions={
          part === null ? (
            <button
              type="button"
              ref={groupsOpener}
              data-hubble-button="quiet"
              data-hubble-key="button-matrix-groups"
            >
              Button Matrix groups
            </button>
          ) : null
        }
        moduleVersion={moduleVersion}
        connections={[connection]}
        selectedConnectionId={connection.connectionId}
        onConnectionChange={() => {}}
        router={router}
        onRouteFailure={failed}
        initialPageView={
          part === "patch" || part === "routes" ? part : initialView
        }
        initialZoom={initialZoom}
        {...(part === null
          ? {
              onPageViewChange: saveView,
              onTabChange: saveTab,
              onZoomChange: saveZoom,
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

async function start(moduleVersion: string) {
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
    zoom?: number;
    automaticTake?: boolean;
    view?: RouterPageView;
    tab?: RouterPageTab;
    salvos?: boolean;
    names?: boolean;
  };
  if (
    (part === "salvos" && settings.salvos !== true) ||
    (part === "names" && settings.names !== true)
  ) {
    element.replaceChildren(pageState("This part of the Router page is no longer here"));
    window.addEventListener("pagehide", () => bridge.dispose(), { once: true });
    return;
  }
  const root = createRoot(element);
  root.render(
    <RouterPage
      moduleVersion={moduleVersion}
      bridge={bridge}
      initial={settings.connection}
      initialAutomaticTake={settings.automaticTake === true}
      initialView={settings.view ?? "patch"}
      initialTab={settings.tab ?? "routes"}
      initialZoom={settings.zoom ?? 100}
      part={part}
      salvosAvailable={settings.salvos === true}
      namesAvailable={settings.names === true}
    />,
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
export function startRouterPage({ version }: { version: string }) {
  const open = (): void => {
    void start(version).catch((error: unknown) => {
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
