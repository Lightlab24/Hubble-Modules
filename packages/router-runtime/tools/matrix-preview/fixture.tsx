// The Matrix view on a simulated router, for the preview (matrix-preview.mts). The page around it
// here is a stand-in: the real page's frame, failed row and last line are router-frame-dest's.
//
// Query: router=ultrix|kumo|big, state=ready|some|failed|reconnecting, closed=1 (Levels folded),
// auto=1 (Automatic Take on), subject=salvo (a salvo against what is on air).
import { useCallback, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { attachPage } from "@hubble/module-sdk/page-kit";

import { MatrixView } from "../../src/frontend/MatrixView.js";
import type {
  MatrixFailure,
  MatrixPress,
  MatrixRouteTable,
} from "../../src/frontend/matrix-model.js";
import {
  routeCellKey,
  type RouteCellOverlay,
} from "../../src/frontend/routes-sheet-model.js";
import { SettingSwitch } from "../../src/frontend/SettingSwitch.js";
import "../../src/frontend/router.css";
import "../../src/frontend/page.css";
import { fixtureRouter, type FixtureRouterName } from "./fixture-data.js";

const query = new URLSearchParams(location.search);
const routerName = (query.get("router") ?? "ultrix") as FixtureRouterName;
const scenario = query.get("state") ?? "ready";
const router = fixtureRouter(routerName);
const allLevels = router.levels.map(({ level }) => level);

type Routes = ReadonlyMap<number, ReadonlyMap<number, number>>;

function withRoutes(
  routes: Routes,
  changes: readonly { destination: number; level: number; source: number }[],
): Routes {
  const next = new Map(routes);
  for (const { destination, level, source } of changes) {
    const row = new Map(next.get(destination) ?? []);
    row.set(level, source);
    next.set(destination, row);
  }
  return next;
}

function initialStaged(): Map<string, RouteCellOverlay> {
  const staged = new Map<string, RouteCellOverlay>();
  if (routerName !== "ultrix" || scenario === "failed") return staged;
  for (const destination of [2, 5])
    for (const level of allLevels)
      staged.set(routeCellKey(destination, level), { source: 3, phase: "staged" });
  return staged;
}

function initialFailed(): Map<string, MatrixFailure> {
  const failed = new Map<string, MatrixFailure>();
  if (routerName === "ultrix" && scenario === "failed")
    for (const level of allLevels)
      failed.set(routeCellKey(5, level), {
        source: 3,
        reason: "Failed: connection unavailable",
      });
  return failed;
}

function initialRoutes(): Routes {
  return routerName === "ultrix" && scenario === "failed"
    ? withRoutes(
        router.routes,
        allLevels.map((level) => ({ destination: 2, level, source: 3 })),
      )
    : router.routes;
}

/** A salvo for the salvo subject: CAM 3 to the directors' monitors and the clients. */
function salvoRoutes(): Routes {
  return withRoutes(
    new Map(),
    [1, 2, 5].flatMap((destination) =>
      allLevels.map((level) => ({ destination, level, source: 3 })),
    ),
  );
}

declare global {
  interface Window {
    /** Read by the preview's checks: what the stand-in page holds. */
    __matrix?: {
      staged: number;
      failed: number;
      armed: number | null;
      ticked: readonly number[];
      presses: MatrixPress[];
    };
  }
}

function FixturePage(): React.JSX.Element {
  const subject = query.get("subject") === "salvo" ? "salvo" : "routes";
  const [live, setLive] = useState<Routes>(initialRoutes);
  const [salvo] = useState<Routes>(salvoRoutes);
  const [staged, setStaged] = useState(initialStaged);
  const [failed, setFailed] = useState(initialFailed);
  const [ticked, setTicked] = useState<readonly number[]>(
    scenario === "some" ? allLevels.slice(0, 3) : allLevels,
  );
  const [armed, setArmed] = useState<number | null>(
    routerName === "ultrix" ? 3 : null,
  );
  const [panelOpen, setPanelOpen] = useState(query.get("closed") !== "1");
  const [automaticTake, setAutomaticTake] = useState(query.get("auto") === "1");
  const [presses] = useState<MatrixPress[]>([]);

  const liveTable = useMemo<MatrixRouteTable>(() => live, [live]);
  const salvoTable = useMemo<MatrixRouteTable>(() => salvo, [salvo]);

  const onPress = useCallback(
    (press: MatrixPress) => {
      presses.push(press);
      setArmed(press.source);
      if (press.action === "none") return;
      if (press.action === "stage" && automaticTake) {
        setLive((routes) =>
          withRoutes(
            routes,
            press.levels.map((level) => ({
              destination: press.destination,
              level,
              source: press.source,
            })),
          ),
        );
        return;
      }
      setStaged((current) => {
        const next = new Map(current);
        for (const level of press.levels) {
          const key = routeCellKey(press.destination, level);
          if (press.action === "unstage") next.delete(key);
          else next.set(key, { source: press.source, phase: "staged" });
        }
        return next;
      });
      if (press.action === "unstage")
        setFailed((current) => {
          const next = new Map(current);
          for (const level of press.levels)
            next.delete(routeCellKey(press.destination, level));
          return next;
        });
    },
    [automaticTake, presses],
  );

  const take = (): void => {
    setLive((routes) =>
      withRoutes(
        routes,
        [...staged].map(([key, { source }]) => {
          const [destination, level] = key.split(":").map(Number);
          return { destination: destination ?? 0, level: level ?? 0, source };
        }),
      ),
    );
    setStaged(new Map());
  };

  const stagedRoutes = new Set(
    [...staged.keys()].map((key) => key.split(":")[0]),
  ).size;
  window.__matrix = {
    staged: stagedRoutes,
    failed: failed.size,
    armed,
    ticked,
    presses,
  };
  const reconnecting = scenario === "reconnecting";

  return (
    <div className="matrix-fixture">
      <header data-hubble-page-header>
        <div data-hubble-page-header-words>
          <h1 data-hubble-page-header-title>Router</h1>
          <span data-hubble-page-header-note>{router.title}</span>
        </div>
      </header>
      <div className="matrix-fixture-body">
        <MatrixView
          subject={subject}
          destinations={router.destinations}
          sources={router.sources}
          levels={router.levels}
          routes={subject === "salvo" ? salvoTable : liveTable}
          onAir={liveTable}
          staged={subject === "salvo" ? new Map() : staged}
          failed={subject === "salvo" ? new Map() : failed}
          tickedLevels={ticked}
          armedSource={armed}
          editable={!reconnecting}
          lockedReason="Waiting for the router to reconnect"
          stale={reconnecting ? "Reconnecting to Router: route truth stale" : null}
          automaticTake={automaticTake}
          levelsPanelOpen={panelOpen}
          onLevelsPanelOpenChange={setPanelOpen}
          onPress={onPress}
          onTickedLevelsChange={setTicked}
          onError={(message) => {
            console.error(message);
          }}
        />
      </div>
      <footer
        ref={pinnedLastLine}
        data-hubble-strip="actions"
        className="matrix-fixture-last-line"
      >
        <button
          type="button"
          data-hubble-button="other"
          data-hubble-key="clear-selection"
          onClick={() => {
            setArmed(null);
          }}
        >
          Clear selection
        </button>
        <button
          type="button"
          data-hubble-button="other"
          data-hubble-key="clear-staged"
          disabled={staged.size === 0}
          onClick={() => {
            setStaged(new Map());
          }}
        >
          Clear staged
        </button>
        <span data-hubble-spacer />
        <span data-hubble-strip-text>
          {failed.size > 0
            ? "1 failed"
            : `${String(stagedRoutes)} ${stagedRoutes === 1 ? "route" : "routes"} staged`}
        </span>
        <SettingSwitch
          label="Automatic Take"
          checked={automaticTake}
          onChange={setAutomaticTake}
        />
        <button
          type="button"
          data-hubble-button="main"
          data-hubble-key="take"
          disabled={staged.size === 0 || reconnecting}
          onClick={take}
        >
          Take {stagedRoutes}
        </button>
      </footer>
    </div>
  );
}

/**
 * As the router page's pinnedStrip: the pinned last line's drawn height, which grows as it wraps,
 * is the page scroller's scroll padding, so nothing focused or scrolled into view stops under it.
 */
function pinnedLastLine(strip: HTMLElement | null): (() => void) | undefined {
  const view = strip?.closest<HTMLElement>(".matrix-fixture");
  if (!strip || !view) return undefined;
  const write = (): void => {
    view.style.setProperty(
      "--fixture-last-line",
      `${String(Math.ceil(strip.getBoundingClientRect().height))}px`,
    );
  };
  const sizes = new ResizeObserver(write);
  sizes.observe(strip);
  write();
  return () => {
    sizes.disconnect();
  };
}

const root = document.getElementById("root");
if (root !== null) {
  // The view mounts kit pieces as it draws, so the kit loads first, as on the Router page.
  void attachPage({ root: document.body }).finally(() => {
    createRoot(root).render(<FixturePage />);
  });
}
