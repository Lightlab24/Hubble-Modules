import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ConnectionView } from "./connection-view.js";
import type {
  RouterPageGuideContext,
  RouterPageTab,
  RouterPageView,
} from "./RouterView.js";
import "./setup-tour.css";

export interface RouterSetupGuideStep {
  readonly id: string;
  readonly title: string;
  /** Optional live check: when true, the tour's step marker shows a green check (like Cyanview). */
  readonly done?: ((connection: ConnectionView, automaticTake: boolean) => boolean) | undefined;
}

export interface RouterSetupGuideStageColumn {
  readonly id: string;
  readonly label: string;
  readonly width: number;
}

export interface RouterSetupGuideStage {
  /** Whether the example Button Matrix shows the router action lane beside Button definition. */
  readonly laneHeader?: string | undefined;
  readonly columns?: readonly RouterSetupGuideStageColumn[] | undefined;
  /** Each row: `[buttonText, ...laneValues]`. */
  readonly rows: readonly (readonly string[])[];
  /** Optional open action-picker preview anchored under the first Action cell. */
  readonly actionList?: readonly {
    readonly heading: string;
    readonly items: readonly string[];
    readonly selected?: string | undefined;
  }[] | undefined;
  /** Which part of the example stage to ring (`"add-action"`, `"list"`, or a column `id`). */
  readonly target?: string | undefined;
}

export interface RouterSetupGuideStop {
  readonly id: string;
  readonly stepId: string;
  readonly title: string;
  readonly tag?: string | undefined;
  /** Tab to open automatically when arriving at this stop. */
  readonly tab?: RouterPageTab | undefined;
  /** Routes/Salvos presentation to open automatically when arriving at this stop. */
  readonly view?: RouterPageView | undefined;
  /** CSS selector(s) in the Router page to ring; first visible match wins. */
  readonly selectors?: readonly string[] | undefined;
  /** Inert Button Matrix stage shown for Button Matrix stops. */
  readonly stage?: RouterSetupGuideStage | undefined;
  readonly prefer?: "below" | "above" | "right" | "left" | undefined;
  readonly summary: string | ((connection: ConnectionView) => string);
  readonly items?: readonly (readonly [term: string, description: string])[] | undefined;
  readonly status?: ((connection: ConnectionView, automaticTake: boolean) => string) | undefined;
  readonly todo?: string | undefined;
}

export interface RouterSetupGuide {
  readonly buttonLabel: string;
  readonly buttonTip: string;
  readonly steps: readonly RouterSetupGuideStep[];
  readonly stops: readonly RouterSetupGuideStop[];
}

interface SpotlightPlacement {
  readonly visible: boolean;
  readonly spot: { readonly left: number; readonly top: number; readonly width: number; readonly height: number };
  readonly clipPath: string;
  readonly tag: { readonly left: number; readonly top: number };
  readonly path: string;
  readonly nudge: string;
}

const EMPTY_PLACEMENT: SpotlightPlacement = {
  visible: false,
  spot: { left: 0, top: 0, width: 0, height: 0 },
  clipPath: "none",
  tag: { left: 0, top: 0 },
  path: "",
  nudge: "",
};

function isVisibleElement(element: Element | null): element is HTMLElement {
  if (!(element instanceof HTMLElement)) return false;
  if (element.hidden || element.getClientRects().length === 0) return false;
  return getComputedStyle(element).visibility !== "hidden";
}

function resolveTargetElements(
  stop: RouterSetupGuideStop,
  stageElement: HTMLElement | null,
): HTMLElement[] {
  if (stop.stage && stageElement) {
    const target = stop.stage.target;
    if (!target) return [];
    const found = stageElement.querySelectorAll(`[data-tour-stage="${target}"]`);
    return [...found].filter(isVisibleElement);
  }
  if (!stop.selectors?.length) return [];
  for (const selector of stop.selectors) {
    const matched = [...document.querySelectorAll(selector)].filter(isVisibleElement);
    if (matched.length > 0) return matched;
  }
  return [];
}

/** Scrolls scrollable ancestors so the ringed target sits comfortably above the bottom card. */
function bringTargetIntoView(
  target: HTMLElement,
  panelTop: number,
  remembered: Map<HTMLElement, { left: number; top: number }>,
): void {
  for (let el = target.parentElement; el && el !== document.body; el = el.parentElement) {
    const style = getComputedStyle(el);
    if (!/(auto|scroll)/u.test(style.overflowX + style.overflowY)) continue;
    const box = el.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    if (el.scrollHeight > el.clientHeight) {
      const top = box.top + 8;
      const bottom = Math.min(box.bottom, panelTop - 16) - 8;
      const shift =
        rect.top < top || rect.bottom - rect.top > bottom - top
          ? rect.top - top
          : rect.bottom > bottom
            ? rect.bottom - bottom
            : 0;
      if (shift) {
        if (!remembered.has(el)) remembered.set(el, { left: el.scrollLeft, top: el.scrollTop });
        el.scrollTop += shift;
      }
    }
  }
}

function measureSpotlight(
  elements: readonly HTMLElement[],
  panelTop: number,
  tagWidth: number,
  tagHeight: number,
  prefer: RouterSetupGuideStop["prefer"],
): SpotlightPlacement {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const floor = panelTop - 10;
  const pad = 5;
  const gap = 34;
  const edge = 10;
  const rects = elements.map((el) => el.getBoundingClientRect());
  if (rects.length === 0) return EMPTY_PLACEMENT;
  const raw = {
    left: Math.min(...rects.map((r) => r.left)),
    top: Math.min(...rects.map((r) => r.top)),
    right: Math.max(...rects.map((r) => r.right)),
    bottom: Math.max(...rects.map((r) => r.bottom)),
  };
  const r = {
    left: Math.max(raw.left, 2),
    top: Math.max(raw.top, 2),
    right: Math.min(raw.right, vw - 2),
    bottom: Math.min(raw.bottom, floor - pad),
  };
  if (r.right - r.left <= 4 || r.bottom - r.top <= 4) return EMPTY_PLACEMENT;

  const hx = r.left - pad;
  const hy = r.top - pad;
  const hw = r.right - r.left + pad * 2;
  const hh = r.bottom - r.top + pad * 2;
  const k = Math.min(9, hw / 2, hh / 2);
  const clipPath =
    `path(evenodd, "M0 0 H${String(vw)} V${String(vh)} H0 Z ` +
    `M${String(hx + k)} ${String(hy)} H${String(hx + hw - k)} A${String(k)} ${String(k)} 0 0 1 ${String(hx + hw)} ${String(hy + k)} ` +
    `V${String(hy + hh - k)} A${String(k)} ${String(k)} 0 0 1 ${String(hx + hw - k)} ${String(hy + hh)} ` +
    `H${String(hx + k)} A${String(k)} ${String(k)} 0 0 1 ${String(hx)} ${String(hy + hh - k)} ` +
    `V${String(hy + k)} A${String(k)} ${String(k)} 0 0 1 ${String(hx + k)} ${String(hy)} Z")`;

  const clamp = (value: number, low: number, high: number) =>
    Math.max(low, Math.min(value, high));
  const cx = (r.left + r.right) / 2;
  const cy = r.top + Math.min((r.bottom - r.top) / 2, 18);
  const candidates = [
    {
      key: "below" as const,
      fits: r.bottom + pad + gap + tagHeight <= floor,
      x: clamp(cx - tagWidth / 2, edge, vw - tagWidth - edge),
      y: r.bottom + pad + gap,
      from: (y: number) => [cx, y - 2] as const,
      to: [cx, r.bottom + pad + 6] as const,
      nudge: "--router-tour-ny: -4px",
    },
    {
      key: "above" as const,
      fits: r.top - pad - gap - tagHeight >= edge,
      x: clamp(cx - tagWidth / 2, edge, vw - tagWidth - edge),
      y: r.top - pad - gap - tagHeight,
      from: (y: number) => [cx, y + tagHeight + 2] as const,
      to: [cx, r.top - pad - 6] as const,
      nudge: "--router-tour-ny: 4px",
    },
    {
      key: "right" as const,
      fits: r.right + pad + gap + tagWidth <= vw - edge,
      x: r.right + pad + gap,
      y: clamp(cy - tagHeight / 2, edge, floor - tagHeight),
      from: () => [r.right + pad + gap - 2, cy] as const,
      to: [r.right + pad + 6, cy] as const,
      nudge: "--router-tour-nx: -4px",
    },
    {
      key: "left" as const,
      fits: true,
      x: Math.max(edge, r.left - pad - gap - tagWidth),
      y: clamp(cy - tagHeight / 2, edge, floor - tagHeight),
      from: () => [r.left - pad - gap + 2, cy] as const,
      to: [r.left - pad - 6, cy] as const,
      nudge: "--router-tour-nx: 4px",
    },
  ];
  const chosen =
    (prefer ? candidates.find((c) => c.key === prefer && c.fits) : undefined) ??
    candidates.find((c) => c.fits) ??
    candidates[3]!;
  const from = chosen.from(chosen.y);
  return {
    visible: true,
    spot: { left: hx, top: hy, width: hw, height: hh },
    clipPath,
    tag: { left: chosen.x, top: chosen.y },
    path: `M ${String(from[0])} ${String(from[1])} L ${String(chosen.to[0])} ${String(chosen.to[1])}`,
    nudge: chosen.nudge,
  };
}

function StageExample({
  stage,
  stageRef,
  top,
  bottom,
}: {
  readonly stage: RouterSetupGuideStage;
  readonly stageRef: React.RefObject<HTMLDivElement | null>;
  readonly top: number;
  readonly bottom: number;
}): React.JSX.Element {
  const columns = stage.columns ?? [];
  const hasLane = Boolean(stage.laneHeader && columns.length > 0);
  const lastRow = stage.rows.length - 1;
  const laneMark = (colIndex: number, rowIndex: number): string =>
    [
      rowIndex === -2 ? "top" : "",
      rowIndex === lastRow ? "bottom" : "",
      colIndex === 0 ? "start" : "",
      colIndex === columns.length - 1 ? "end" : "",
    ]
      .filter(Boolean)
      .join(" ");

  return (
    <div
      ref={stageRef}
      className="router-tour-stage"
      aria-hidden="true"
      style={{ top, bottom }}
    >
      <div data-hubble-strip="toolbar">
        <span data-hubble-strip-title>Button Matrix</span>
        <span data-hubble-strip-text>In HubDash · example</span>
      </div>
      <div data-hubble-strip="toolbar">
        <button
          type="button"
          data-hubble-button="quiet"
          data-hubble-key="tour-stage-add-button"
          tabIndex={-1}
        >
          + Button
        </button>
        <button
          type="button"
          data-hubble-button="quiet"
          data-hubble-key="tour-stage-add-action"
          data-tour-stage="add-action"
          tabIndex={-1}
        >
          + Action
        </button>
      </div>
      <table
        className="router-tour-stage-grid"
        data-hubble-sheet=""
        data-hubble-lanes=""
        aria-label="Example Button Matrix"
      >
        <colgroup>
          <col style={{ width: 34 }} />
          <col style={{ width: 80 }} />
          <col style={{ width: 120 }} />
          <col style={{ width: 72 }} />
          {hasLane
            ? columns.map((col) => (
                <col key={col.id} style={{ width: col.width }} />
              ))
            : null}
          <col />
        </colgroup>
        <thead>
          <tr>
            <th data-hubble-corner="" />
            <th scope="colgroup" colSpan={3} data-hubble-lane-header="">
              Button definition
            </th>
            {hasLane ? (
              <th
                scope="colgroup"
                colSpan={columns.length}
                data-hubble-lane-header=""
                data-hubble-lane="top start end"
                data-tour-stage="lane"
              >
                {stage.laneHeader}
              </th>
            ) : null}
            <th />
          </tr>
          <tr>
            <th data-hubble-corner="" />
            <th scope="col" data-hubble-column-heading="">
              Button ID
            </th>
            <th scope="col" data-hubble-column-heading="">
              Button Text
            </th>
            <th scope="col" data-hubble-column-heading="">
              Enabled
            </th>
            {hasLane
              ? columns.map((col, idx) => (
                  <th
                    key={col.id}
                    scope="col"
                    data-hubble-column-heading=""
                    data-hubble-lane={laneMark(idx, -1)}
                    data-tour-stage={col.id}
                  >
                    {col.label}
                  </th>
                ))
              : null}
            <th />
          </tr>
        </thead>
        <tbody>
          {stage.rows.map((row, rowIndex) => (
            <tr key={String(rowIndex)}>
              <td data-hubble-row-number="">{rowIndex + 1}</td>
              <td data-hubble-row={`ex-${String(rowIndex)}`} data-hubble-column="id">
                {rowIndex + 1}
              </td>
              <td data-hubble-row={`ex-${String(rowIndex)}`} data-hubble-column="text">
                {row[0] ?? ""}
              </td>
              <td data-hubble-row={`ex-${String(rowIndex)}`} data-hubble-column="enabled">
                <input
                  type="checkbox"
                  data-hubble-check=""
                  data-hubble-key={`tour-stage-enabled-${String(rowIndex)}`}
                  defaultChecked
                  tabIndex={-1}
                  readOnly
                />
              </td>
              {hasLane
                ? columns.map((col, colIndex) => {
                    const value = row[colIndex + 1] ?? "";
                    const isCheck = value === "✓";
                    return (
                      <td
                        key={col.id}
                        data-hubble-row={`ex-${String(rowIndex)}`}
                        data-hubble-column={col.id}
                        data-hubble-lane={laneMark(colIndex, rowIndex)}
                      >
                        {isCheck ? (
                          <input
                            type="checkbox"
                            data-hubble-check=""
                            data-hubble-key={`tour-stage-${col.id}-${String(rowIndex)}`}
                            defaultChecked
                            tabIndex={-1}
                            readOnly
                          />
                        ) : (
                          value
                        )}
                      </td>
                    );
                  })
                : null}
              <td />
            </tr>
          ))}
        </tbody>
      </table>
      {stage.actionList ? (
        <div
          className="router-tour-stage-list"
          data-tour-stage="list"
          data-hubble-own="A picture of the Button Matrix Action picker held open for the setup tour"
          style={{ left: 452, top: 144 }}
        >
          <span className="router-tour-stage-search">Type to search</span>
          {stage.actionList.map((group) => (
            <div key={group.heading}>
              <b>{group.heading}</b>
              {group.items.map((item) => (
                <div
                  key={item}
                  className={
                    item === group.selected ? "router-tour-stage-on" : undefined
                  }
                >
                  {item}
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Creates the Setup tour header button and spotlight overlay for a router module. */
export function createRouterSetupTour(
  guide: RouterSetupGuide,
): React.ComponentType<RouterPageGuideContext> {
  return function RouterSetupTour(context: RouterPageGuideContext) {
    const [open, setOpen] = useState(false);
    const [index, setIndex] = useState(0);
    const [placement, setPlacement] = useState<SpotlightPlacement>(EMPTY_PLACEMENT);
    const [stageBounds, setStageBounds] = useState({ top: 96, bottom: 260 });
    const toggleRef = useRef<HTMLButtonElement | null>(null);
    const panelRef = useRef<HTMLElement | null>(null);
    const tagRef = useRef<HTMLDivElement | null>(null);
    const stageRef = useRef<HTMLDivElement | null>(null);
    const nextButtonRef = useRef<HTMLButtonElement | null>(null);
    const scrolledRef = useRef(new Map<HTMLElement, { left: number; top: number }>());

    const stop = guide.stops[Math.max(0, Math.min(guide.stops.length - 1, index))]!;
    const stepIndex = Math.max(
      0,
      guide.steps.findIndex((item) => item.id === stop.stepId),
    );
    const step = guide.steps[stepIndex];
    const stepDone = step?.done?.(context.connection, context.automaticTake) === true;
    const isLast = index >= guide.stops.length - 1;

    const closeTour = useCallback(() => {
      for (const [scroller, pos] of scrolledRef.current) {
        scroller.scrollLeft = pos.left;
        scroller.scrollTop = pos.top;
      }
      scrolledRef.current.clear();
      setOpen(false);
      queueMicrotask(() => toggleRef.current?.focus());
    }, []);

    const goTo = useCallback(
      (nextIndex: number) => {
        const clamped = Math.max(0, Math.min(guide.stops.length - 1, nextIndex));
        setIndex(clamped);
      },
      [],
    );

    // Switch tab/view automatically for stops that target a specific area of the Router page.
    useEffect(() => {
      if (!open) return;
      if (stop.tab && context.tab !== stop.tab) context.openTab(stop.tab);
      if (stop.view && context.view !== stop.view) context.openView(stop.view);
    }, [open, stop, context]);

    // Move focus to Next when the tour opens.
    useEffect(() => {
      if (open) nextButtonRef.current?.focus({ preventScroll: true });
    }, [open]);

    // Keyboard shortcuts while the tour is open.
    useEffect(() => {
      if (!open) return;
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          event.preventDefault();
          closeTour();
        } else if (event.key === "ArrowRight") {
          event.preventDefault();
          if (!isLast) goTo(index + 1);
        } else if (event.key === "ArrowLeft") {
          event.preventDefault();
          if (index > 0) goTo(index - 1);
        }
      };
      window.addEventListener("keydown", onKeyDown);
      return () => window.removeEventListener("keydown", onKeyDown);
    }, [open, index, isLast, closeTour, goTo]);

    // Bring target into view on stop change, then keep spotlight aligned as layouts settle.
    useLayoutEffect(() => {
      if (!open) {
        setPlacement(EMPTY_PLACEMENT);
        return;
      }
      let brought = false;
      const update = () => {
        const panelRect = panelRef.current?.getBoundingClientRect();
        const panelTop = panelRect ? panelRect.top : window.innerHeight - 220;
        const tabRow = document.querySelector(".router-tab-row")?.getBoundingClientRect();
        setStageBounds({
          top: Math.round((tabRow?.bottom ?? 84) + 12),
          bottom: Math.round(window.innerHeight - panelTop + 14),
        });
        const targets = resolveTargetElements(stop, stageRef.current);
        if (!brought && targets[0] && !stop.stage) {
          brought = true;
          bringTargetIntoView(targets[0], panelTop, scrolledRef.current);
        }
        const tagRect = tagRef.current?.getBoundingClientRect();
        setPlacement(
          measureSpotlight(
            targets,
            panelTop,
            tagRect?.width || 140,
            tagRect?.height || 26,
            stop.prefer,
          ),
        );
      };
      update();
      const timer = window.setInterval(update, 180);
      window.addEventListener("resize", update);
      return () => {
        window.clearInterval(timer);
        window.removeEventListener("resize", update);
      };
    }, [open, stop, context.tab, context.view]);

    const summary =
      typeof stop.summary === "function"
        ? stop.summary(context.connection)
        : stop.summary;
    const statusText = stop.status?.(context.connection, context.automaticTake) ?? "";
    const tagText = stop.tag ?? stop.title;

    return (
      <>
        <button
          ref={toggleRef}
          type="button"
          data-hubble-button="quiet"
          data-hubble-key="tour"
          aria-pressed={open}
          data-hubble-tip={guide.buttonTip}
          onClick={() => {
            if (open) {
              closeTour();
            } else {
              setIndex(0);
              setOpen(true);
            }
          }}
        >
          {context.narrow ? "Tour" : guide.buttonLabel}
        </button>
        {open && typeof document !== "undefined"
          ? createPortal(
              <div className="router-tour">
                <div
                  className="router-tour-dim"
                  aria-hidden="true"
                  style={{ clipPath: placement.clipPath }}
                />
                {stop.stage ? (
                  <StageExample
                    stage={stop.stage}
                    stageRef={stageRef}
                    top={stageBounds.top}
                    bottom={stageBounds.bottom}
                  />
                ) : null}
                {placement.visible ? (
                  <>
                    <div
                      className="router-tour-spot"
                      aria-hidden="true"
                      data-hubble-own="The setup tour ringing the part of the Router page this stop explains"
                      style={placement.spot}
                    />
                    <svg className="router-tour-lines" aria-hidden="true">
                      <defs>
                        <marker
                          id="router-tour-tip"
                          viewBox="0 0 10 10"
                          refX="8"
                          refY="5"
                          markerWidth="5"
                          markerHeight="5"
                          orient="auto-start-reverse"
                        >
                          <path d="M 0 0 L 10 5 L 0 10 z" />
                        </marker>
                      </defs>
                      <g
                        className="router-tour-lead"
                        data-hubble-own="The setup tour arrow from its label to the ringed control"
                        style={
                          placement.nudge
                            ? (Object.fromEntries([
                                placement.nudge.split(":").map((part) => part.trim()),
                              ]) as React.CSSProperties)
                            : undefined
                        }
                      >
                        <path
                          d={placement.path}
                          markerEnd="url(#router-tour-tip)"
                        />
                      </g>
                    </svg>
                    <div
                      ref={tagRef}
                      key={stop.id}
                      className="router-tour-tag"
                      aria-hidden="true"
                      data-hubble-own="The setup tour label beside the ringed control"
                      style={placement.tag}
                    >
                      {tagText}
                    </div>
                  </>
                ) : null}
                <section
                  ref={panelRef}
                  className="router-tour-panel"
                  data-done={String(stepDone)}
                  data-hubble-own="The setup tour card pinned at the bottom of the page so controls stay usable under it"
                  aria-labelledby="router-tour-title"
                  aria-describedby="router-tour-summary"
                >
                  <progress
                    className="router-tour-progress"
                    data-hubble-progress=""
                    aria-label="Setup tour progress"
                    max={guide.stops.length}
                    value={index + 1}
                  />
                  <div className="router-tour-panel-body">
                    <div className="router-tour-step">
                      <b
                        className="router-tour-marker"
                        aria-label={stepDone ? "Done" : `Step ${String(stepIndex + 1)}`}
                      >
                        {stepDone ? (
                          <svg
                            width="11"
                            height="11"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="3"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M20 6 9 17l-5-5" />
                          </svg>
                        ) : (
                          stepIndex + 1
                        )}
                      </b>
                      <span>{step?.title ?? ""}</span>
                      <span className="router-tour-count">
                        {index + 1} of {guide.stops.length}
                      </span>
                    </div>
                    <h3 id="router-tour-title">{stop.title}</h3>
                    <p id="router-tour-summary">{summary}</p>
                    {stop.items && stop.items.length > 0 ? (
                      <dl className="router-tour-defs">
                        {stop.items.map(([term, description]) => (
                          <div key={term}>
                            <dt>{term}</dt>
                            <dd>{description}</dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}
                    {statusText ? (
                      <p className="router-tour-status">{statusText}</p>
                    ) : null}
                  </div>
                  <footer className="router-tour-footer">
                    <p
                      className="router-tour-todo"
                      style={stop.todo ? undefined : { visibility: "hidden" }}
                    >
                      <strong>What to do:</strong> {stop.todo ?? ""}
                    </p>
                    <span className="router-tour-buttons">
                      <button
                        type="button"
                        data-hubble-button="quiet"
                        data-hubble-key="tour-exit"
                        onClick={closeTour}
                      >
                        Exit tour
                      </button>
                      <button
                        type="button"
                        data-hubble-button="quiet"
                        data-hubble-key="tour-back"
                        disabled={index === 0}
                        onClick={() => goTo(index - 1)}
                      >
                        Back
                      </button>
                      <button
                        ref={nextButtonRef}
                        type="button"
                        data-hubble-button="main"
                        data-hubble-key="tour-next"
                        className="router-tour-next"
                        onClick={() => {
                          if (isLast) closeTour();
                          else goTo(index + 1);
                        }}
                      >
                        {isLast ? "Done" : "Next"}
                      </button>
                    </span>
                  </footer>
                </section>
              </div>,
              document.body,
            )
          : null}
      </>
    );
  };
}
