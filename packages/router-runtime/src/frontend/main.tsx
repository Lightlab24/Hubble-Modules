import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { failureReason, showFailure } from "./failure-toast.js";
import { createRoot } from "react-dom/client";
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
import { initializeRouterZoom } from "./zoom-storage.js";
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
  useEffect(() => {
    const listener = (event: Event) =>
      failed(
        `Router page zoom wasn't saved: ${failureReason((event as CustomEvent).detail)}`,
      );
    window.addEventListener("router-preference-failure", listener);
    return () =>
      window.removeEventListener("router-preference-failure", listener);
  }, []);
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
    <main className="router-page">
      {part === null ? (
        <details className="router-groups">
          <summary>Button Matrix: Automatic Take and groups</summary>
          <ButtonMatrixSettings
            bridge={bridge}
            revision={revision}
            failed={failed}
          />
        </details>
      ) : null}
      <RouterView
        moduleVersion={moduleVersion}
        connections={[connection]}
        selectedConnectionId={connection.connectionId}
        onConnectionChange={() => {}}
        router={router}
        onRouteFailure={failed}
        initialPageView={
          part === "patch" || part === "routes" ? part : initialView
        }
        {...(part === null
          ? { onPageViewChange: saveView, onTabChange: saveTab }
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
                `Router names weren't refreshed: ${failureReason(error)}. Try Refresh router names again.`,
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

async function start(moduleVersion: string) {
  const element = document.getElementById("root")!;
  connection ??= connectModuleFrontend(window);
  connection.catch(() => {
    connection = undefined;
  });
  const bridge = await connection;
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
    element.textContent = "This part of the Router page is no longer here.";
    window.addEventListener("pagehide", () => bridge.dispose(), { once: true });
    return;
  }
  const settings = (await bridge.call("settings")) as unknown as {
    connection: ConnectionView;
    zoom: number;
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
    element.textContent = "This part of the Router page is no longer here.";
    window.addEventListener("pagehide", () => bridge.dispose(), { once: true });
    return;
  }
  let zoomTail: Promise<unknown> = Promise.resolve();
  initializeRouterZoom(
    JSON.stringify({ version: 1, zoom: settings.zoom }),
    // A part's window opens at the saved zoom and can zoom, but only the whole page saves it.
    part !== null
      ? () => {}
      : (value) => {
          const zoom: unknown = JSON.parse(value).zoom;
          zoomTail = zoomTail
            .then(() => bridge.call("set-zoom", zoom as number))
            .catch((error) => {
              // Keep the current visual preference usable; explain failed persistence.
              window.dispatchEvent(
                new CustomEvent("router-preference-failure", {
                  detail: error,
                }),
              );
            });
        },
  );
  const root = createRoot(element);
  root.render(
    <RouterPage
      moduleVersion={moduleVersion}
      bridge={bridge}
      initial={settings.connection}
      initialAutomaticTake={settings.automaticTake === true}
      initialView={settings.view ?? "patch"}
      initialTab={settings.tab ?? "routes"}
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
      view.className = "router-page-failure";
      view.setAttribute("role", "alert");
      const heading = document.createElement("h2");
      heading.textContent = "Router page could not open";
      const reason = document.createElement("p");
      reason.textContent = failureReason(error);
      const retry = document.createElement("button");
      retry.type = "button";
      retry.dataset.hubbleButton = "other";
      retry.textContent = "Try again";
      retry.addEventListener("click", () => {
        element.replaceChildren();
        open();
      });
      view.append(heading, reason, retry);
      element.replaceChildren(view);
      retry.focus();
    });
  };
  open();
}
