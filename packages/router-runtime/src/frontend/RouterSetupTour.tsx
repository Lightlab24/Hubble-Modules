import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ConnectionView } from "./connection-view.js";
import type {
  RouterPageGuideContext,
  RouterPageTab,
  RouterPageView,
} from "./RouterView.js";
import "./setup-tour.css";

/** Formats a count with singular/plural noun, matching Cyanview's live status lines. */
export function pluralize(count: number, one: string, many = `${one}s`): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

/** Formats the active simulated or loaded dimensions from live `ConnectionView` without hardcoding sizes. */
export function formatLiveRouterSize(connection: ConnectionView): string {
  const sources =
    connection.effectiveSourceCount ??
    connection.detectedSourceCount ??
    connection.sourceLimit;
  const destinations =
    connection.effectiveDestinationCount ??
    connection.detectedDestinationCount ??
    connection.destinationLimit;
  const dims =
    sources != null && destinations != null
      ? `${String(sources)} × ${String(destinations)}`
      : "auto-detected size";
  if ("levels" in connection && typeof connection.levels === "number") {
    return `${dims}, ${pluralize(connection.levels, "level")}`;
  }
  return dims;
}

export interface HydratedStageNames {
  readonly connectionName: string;
  readonly groupName: string;
  readonly groupAction: (base: string) => string;
  readonly src1Address: string;
  readonly src1Label: string;
  readonly src2Address: string;
  readonly src2Label: string;
  readonly dst1Address: string;
  readonly dst1Label: string;
  readonly dstCycle: string;
  readonly salvoName: string;
}

/** Pulls real connection, routing group, source, destination, and salvo names for Button Matrix examples. */
export function hydrateStageNames(
  context: RouterPageGuideContext,
  fallbackName: string,
): HydratedStageNames {
  const connectionName = context.connection.name.trim() || fallbackName;
  const groupName = context.facts.groupNames[0]?.trim() || "Program";
  const src1 = context.facts.sourceNames[0];
  const src2 = context.facts.sourceNames[1];
  const dst1 = context.facts.destinationNames[0];
  const dst2 = context.facts.destinationNames[1];
  const dst3 = context.facts.destinationNames[2];
  const salvoName = context.facts.salvoNames[0]?.trim() || "Show Open";
  return {
    connectionName,
    groupName,
    groupAction: (base: string) => `${base} — ${groupName}`,
    src1Address: String(src1?.address ?? 1),
    src1Label: src1?.label || "CAM 1",
    src2Address: String(src2?.address ?? 2),
    src2Label: src2?.label || "CAM 2",
    dst1Address: String(dst1?.address ?? 1),
    dst1Label: dst1?.label || "PGM MON",
    dstCycle: [dst1?.address ?? 1, dst2?.address ?? 2, dst3?.address ?? 3].join(","),
    salvoName,
  };
}

export interface RouterSetupGuideStep {
  readonly id: string;
  readonly title: string;
  /** Live completion check: when true, the step marker ticks green (like Cyanview). */
  readonly done?: ((context: RouterPageGuideContext) => boolean) | undefined;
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
  /** Optional open action-picker preview anchored dynamically under row 1's Action cell. */
  readonly actionList?: readonly {
    readonly heading: string;
    readonly items: readonly string[];
    readonly selected?: string | undefined;
  }[] | undefined;
  /** Which part(s) of the example stage to ring (`"add-action"`, `"list"`, column `id`, or multiple). */
  readonly target?: string | readonly string[] | undefined;
}

export interface RouterSetupGuideTargetSpec {
  readonly selector: string;
  /** Measures a `<th>` down its whole visible table column (or across its row), like Cyanview's `sheetLine()`. */
  readonly sheetLine?: boolean | undefined;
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
  /** Single-target fallback chain: first visible match wins. */
  readonly selectors?: readonly string[] | undefined;
  /** Multi-target spotlight: every visible target in this list is ringed together as one box. */
  readonly targets?: readonly (string | RouterSetupGuideTargetSpec)[] | undefined;
  /** Inert Button Matrix stage shown for Button Matrix stops (static or hydrated from live workspace names). */
  readonly stage?:
    | RouterSetupGuideStage
    | ((context: RouterPageGuideContext) => RouterSetupGuideStage)
    | undefined;
  readonly prefer?: "below" | "above" | "right" | "left" | undefined;
  /** Optional side-effect when entering this stop (e.g. unfolding the docked Levels panel). */
  readonly onEnter?: ((context: RouterPageGuideContext) => void) | undefined;
  readonly summary: string | ((context: RouterPageGuideContext) => string);
  readonly items?: readonly (readonly [term: string, description: string])[] | undefined;
  readonly status?: ((context: RouterPageGuideContext) => string) | undefined;
  /** Renders live step completion pills (with green checkmarks) for final verification stops. */
  readonly showMilestones?: boolean | undefined;
  readonly todo?: string | undefined;
}

export interface RouterSetupGuide {
  readonly buttonLabel: string;
  readonly buttonTip: string;
  readonly steps: readonly RouterSetupGuideStep[];
  readonly stops: readonly RouterSetupGuideStop[];
}

interface MeasuredBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

interface MeasuredTarget {
  readonly el: HTMLElement;
  readonly rect: () => MeasuredBox;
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

/** Promotes a docked Levels body marker to its enclosing side-panel container inside `.router-matrix-body`. */
function promoteSpotlightElement(element: HTMLElement): HTMLElement {
  if (element.dataset.tourTarget === "levels-panel") {
    let cursor: HTMLElement | null = element;
    while (cursor?.parentElement && cursor.parentElement !== document.body) {
      if (cursor.parentElement.classList.contains("router-matrix-body")) {
        return isVisibleElement(cursor) ? cursor : element;
      }
      cursor = cursor.parentElement;
    }
    const aside = element.closest<HTMLElement>("aside");
    if (aside && isVisibleElement(aside)) return aside;
  }
  return element;
}

/** Measures a table header down its whole visible column (or across its row), matching Cyanview's `sheetLine()`. */
function sheetLineTarget(head: HTMLElement): MeasuredTarget {
  return {
    el: head,
    rect() {
      const a = head.getBoundingClientRect();
      const table = head.closest("table");
      if (!table) return a;
      const container =
        head.closest<HTMLElement>(
          "[data-hubble-sheet-scroll], .router-tour-stage, .router-sheet-viewport",
        ) ?? table;
      const box = container.getBoundingClientRect();
      if (head.getAttribute("scope") === "row" || head.closest("tbody")) {
        const row = head.closest("tr")?.getBoundingClientRect() ?? a;
        return {
          left: a.left,
          top: row.top,
          right: Math.min(row.right, box.right),
          bottom: row.bottom,
        };
      }
      return {
        left: a.left,
        top: a.top,
        right: a.right,
        bottom: Math.min(table.getBoundingClientRect().bottom, box.bottom),
      };
    },
  };
}

function plainTarget(element: HTMLElement): MeasuredTarget {
  const target = promoteSpotlightElement(element);
  return {
    el: target,
    rect: () => {
      const box = target.getBoundingClientRect();
      const stage = target.closest<HTMLElement>(".router-tour-stage");
      if (!stage) return box;
      const stageBox = stage.getBoundingClientRect();
      return {
        left: Math.max(box.left, stageBox.left + 2),
        top: Math.max(box.top, stageBox.top + 2),
        right: Math.min(box.right, stageBox.right - 2),
        bottom: Math.min(box.bottom, stageBox.bottom - 2),
      };
    },
  };
}

function resolveMeasuredTargets(
  stop: RouterSetupGuideStop,
  resolvedStage: RouterSetupGuideStage | null,
  stageElement: HTMLElement | null,
): MeasuredTarget[] {
  if (resolvedStage && stageElement) {
    const raw = resolvedStage.target;
    if (!raw) return [];
    const names = Array.isArray(raw) ? raw : [raw];
    const results: MeasuredTarget[] = [];
    for (const name of names) {
      const matched = [
        ...stageElement.querySelectorAll(`[data-tour-stage="${name}"]`),
      ].filter(isVisibleElement);
      for (const el of matched) {
        results.push(
          el.tagName === "TH" ? sheetLineTarget(el) : plainTarget(el),
        );
      }
    }
    return results;
  }
  if (stop.targets?.length) {
    const results: MeasuredTarget[] = [];
    for (const entry of stop.targets) {
      const spec =
        typeof entry === "string"
          ? { selector: entry, sheetLine: false }
          : entry;
      const matched = [...document.querySelectorAll(spec.selector)].filter(
        isVisibleElement,
      );
      for (const el of matched) {
        results.push(
          spec.sheetLine ? sheetLineTarget(el) : plainTarget(el),
        );
      }
    }
    if (results.length > 0) return results;
  }
  if (!stop.selectors?.length) return [];
  for (const selector of stop.selectors) {
    const matched = [...document.querySelectorAll(selector)].filter(
      isVisibleElement,
    );
    if (matched.length > 0) return matched.map(plainTarget);
  }
  return [];
}

/** Scrolls horizontal (respecting frozen columns) and vertical scrollers so the ringed target sits above the card. */
function bringTargetIntoView(
  target: MeasuredTarget,
  panelTop: number,
  remembered: Map<HTMLElement, { left: number; top: number }>,
): void {
  const remember = (el: HTMLElement) => {
    if (!remembered.has(el)) {
      remembered.set(el, { left: el.scrollLeft, top: el.scrollTop });
    }
  };
  for (
    let el = target.el.parentElement;
    el && el !== document.body;
    el = el.parentElement
  ) {
    const style = getComputedStyle(el);
    if (!/(auto|scroll)/u.test(style.overflowX + style.overflowY)) continue;
    const box = el.getBoundingClientRect();
    if (el.scrollWidth > el.clientWidth) {
      const r = target.el.getBoundingClientRect();
      const frozen = [
        ...(target.el
          .closest("table")
          ?.querySelectorAll("th[data-hubble-frozen]") ?? []),
      ]
        .filter(isVisibleElement)
        .map((th) => th.getBoundingClientRect().right);
      const left =
        Math.max(
          box.left,
          target.el.matches("[data-hubble-frozen]")
            ? box.left
            : Math.max(box.left, ...frozen),
        ) + 8;
      const right = box.right - 8;
      const shift =
        r.left < left
          ? r.left - left
          : r.right > right
            ? Math.min(r.right - right, r.left - left)
            : 0;
      if (shift) {
        remember(el);
        el.scrollLeft += shift;
      }
    }
    if (el.scrollHeight > el.clientHeight) {
      const lit = target.rect();
      const top = box.top + 8;
      const bottom = Math.min(box.bottom, panelTop - 16) - 8;
      const shift =
        lit.top < top || lit.bottom - lit.top > bottom - top
          ? lit.top - top
          : lit.bottom > bottom
            ? lit.bottom - bottom
            : 0;
      if (shift) {
        remember(el);
        el.scrollTop += shift;
      }
    }
  }
}

function boxesOverlap(
  a: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number },
  b: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number },
): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function measureSpotlight(
  targets: readonly MeasuredTarget[],
  panelRect: MeasuredBox,
  footerTop: number | null,
  headerBottom: number,
  tagWidth: number,
  tagHeight: number,
  prefer: RouterSetupGuideStop["prefer"],
): SpotlightPlacement {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const pad = 5;
  const gap = 34;
  const edge = 10;
  const topEdge = Math.max(edge, Math.round(headerBottom + 8));
  const rects = targets.map((t) => t.rect());
  if (rects.length === 0) return EMPTY_PLACEMENT;
  const raw = {
    left: Math.min(...rects.map((r) => r.left)),
    top: Math.min(...rects.map((r) => r.top)),
    right: Math.max(...rects.map((r) => r.right)),
    bottom: Math.max(...rects.map((r) => r.bottom)),
  };
  // Targets completely beside the centered bottom card (like the right-docked Levels panel) or
  // below it (like footer buttons such as Also on router) should not be clipped at panelRect.top.
  const clearsPanelHorizontally =
    raw.left >= panelRect.right + pad || raw.right <= panelRect.left - pad;
  const belowPanel = raw.top >= panelRect.bottom - 2;
  const maxBottom = belowPanel
    ? vh - pad - 2
    : clearsPanelHorizontally
      ? (footerTop !== null ? footerTop - pad - 2 : vh - pad - 2)
      : panelRect.top - 10 - pad;
  const r = {
    left: Math.max(raw.left, 2),
    top: Math.max(raw.top, 2),
    right: Math.min(raw.right, vw - 2),
    bottom: Math.min(raw.bottom, maxBottom),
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
  const panelGuard = {
    left: panelRect.left - 8,
    top: panelRect.top - 8,
    right: panelRect.right + 8,
    bottom: panelRect.bottom + 8,
  };
  const tagFitsBox = (x: number, y: number): boolean => {
    const tagBox = { left: x, top: y, right: x + tagWidth, bottom: y + tagHeight };
    return (
      x >= edge &&
      x + tagWidth <= vw - edge &&
      y >= topEdge &&
      y + tagHeight <= vh - edge &&
      !boxesOverlap(tagBox, panelGuard)
    );
  };
  const cx = (r.left + r.right) / 2;
  const sideBottomLimit = belowPanel ? vh - edge : Math.min(vh - edge, panelRect.top - 10);
  const minCy = topEdge + tagHeight / 2;
  const maxCy = Math.max(minCy, sideBottomLimit - tagHeight / 2);
  const cy = belowPanel
    ? clamp((r.top + r.bottom) / 2, topEdge + tagHeight / 2, vh - edge - tagHeight / 2)
    : clamp(r.top + Math.min((r.bottom - r.top) / 2, 28), minCy, maxCy);
  const safeSideY = belowPanel
    ? clamp(cy - tagHeight / 2, topEdge, vh - edge - tagHeight)
    : clamp(cy - tagHeight / 2, topEdge, Math.max(topEdge, sideBottomLimit - tagHeight));

  const belowX = clamp(cx - tagWidth / 2, edge, vw - tagWidth - edge);
  const belowY = r.bottom + pad + gap;
  const aboveX = clamp(cx - tagWidth / 2, edge, vw - tagWidth - edge);
  const aboveY = r.top - pad - gap - tagHeight;
  const rightX = r.right + pad + gap;
  const leftX = r.left - pad - gap - tagWidth;

  const candidates = [
    {
      key: "below" as const,
      fits: tagFitsBox(belowX, belowY),
      x: belowX,
      y: belowY,
      from: (y: number) => [cx, y - 2] as const,
      to: [cx, r.bottom + pad + 6] as const,
      nudge: "--router-tour-ny: -4px",
    },
    {
      key: "above" as const,
      fits: tagFitsBox(aboveX, aboveY),
      x: aboveX,
      y: aboveY,
      from: (y: number) => [cx, y + tagHeight + 2] as const,
      to: [cx, r.top - pad - 6] as const,
      nudge: "--router-tour-ny: 4px",
    },
    {
      key: "right" as const,
      fits: tagFitsBox(rightX, safeSideY),
      x: rightX,
      y: safeSideY,
      from: () => [rightX - 2, cy] as const,
      to: [r.right + pad + 6, cy] as const,
      nudge: "--router-tour-nx: -4px",
    },
    {
      key: "left" as const,
      fits: tagFitsBox(leftX, safeSideY),
      x: leftX,
      y: safeSideY,
      from: () => [leftX + tagWidth + 2, cy] as const,
      to: [r.left - pad - 6, cy] as const,
      nudge: "--router-tour-nx: 4px",
    },
  ];
  const chosen =
    (prefer ? candidates.find((c) => c.key === prefer && c.fits) : undefined) ??
    candidates.find((c) => c.fits);
  if (!chosen) {
    // Full-area ring where no outside margin remains: keep the tag cleanly inside top-right below tabs.
    const insetX = clamp(r.right - tagWidth - 12, edge, vw - tagWidth - edge);
    const insetY = clamp(
      r.top + 10,
      topEdge,
      Math.max(topEdge, sideBottomLimit - tagHeight),
    );
    return {
      visible: true,
      spot: { left: hx, top: hy, width: hw, height: hh },
      clipPath,
      tag: { left: insetX, top: insetY },
      path: "",
      nudge: "",
    };
  }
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

/** Positions the inert Action picker directly below row 1's Action cell inside the stage. */
function anchorStageList(stageEl: HTMLElement | null): void {
  if (!stageEl) return;
  const listEl = stageEl.querySelector<HTMLElement>(".router-tour-stage-list");
  if (!listEl) return;
  const actionCell = stageEl.querySelector<HTMLElement>(
    'tbody td[data-hubble-column="action"]',
  );
  if (!actionCell) return;
  const box = stageEl.getBoundingClientRect();
  const at = actionCell.getBoundingClientRect();
  listEl.style.left = `${String(Math.round(at.left - box.left - stageEl.clientLeft))}px`;
  listEl.style.top = `${String(Math.round(at.bottom - box.top - stageEl.clientTop + 4))}px`;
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

  // Keep the stage inert (matching Cyanview) and anchor any open Action picker without re-rendering parent.
  useLayoutEffect(() => {
    const stageEl = stageRef.current;
    if (!stageEl) return;
    stageEl.inert = true;
    anchorStageList(stageEl);
  });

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
              <td
                data-hubble-row={`ex-${String(rowIndex)}`}
                data-hubble-column="id"
              >
                {rowIndex + 1}
              </td>
              <td
                data-hubble-row={`ex-${String(rowIndex)}`}
                data-hubble-column="text"
              >
                {row[0] ?? ""}
              </td>
              <td
                data-hubble-row={`ex-${String(rowIndex)}`}
                data-hubble-column="enabled"
              >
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

/** Creates the button-only Setup tour header button and spotlight overlay for a router module. */
export function createRouterSetupTour(
  guide: RouterSetupGuide,
): React.ComponentType<RouterPageGuideContext> {
  return function RouterSetupTour(context: RouterPageGuideContext) {
    const [open, setOpen] = useState(false);
    const [index, setIndex] = useState(0);
    const [placement, setPlacement] =
      useState<SpotlightPlacement>(EMPTY_PLACEMENT);
    const [panelBottom, setPanelBottom] = useState(48);
    const [stageBounds, setStageBounds] = useState({ top: 96, bottom: 260 });
    const toggleRef = useRef<HTMLButtonElement | null>(null);
    const panelRef = useRef<HTMLElement | null>(null);
    const tagRef = useRef<HTMLDivElement | null>(null);
    const stageRef = useRef<HTMLDivElement | null>(null);
    const nextButtonRef = useRef<HTMLButtonElement | null>(null);
    const scrolledRef = useRef(
      new Map<HTMLElement, { left: number; top: number }>(),
    );

    const stop =
      guide.stops[Math.max(0, Math.min(guide.stops.length - 1, index))]!;
    const stepIndex = Math.max(
      0,
      guide.steps.findIndex((item) => item.id === stop.stepId),
    );
    const step = guide.steps[stepIndex];
    const stepDone = step?.done?.(context) === true;
    const isLast = index >= guide.stops.length - 1;
    const resolvedStage =
      typeof stop.stage === "function"
        ? stop.stage(context)
        : (stop.stage ?? null);
    const resolvedStageRef = useRef(resolvedStage);
    resolvedStageRef.current = resolvedStage;

    const closeTour = useCallback(() => {
      for (const [scroller, pos] of scrolledRef.current) {
        scroller.scrollLeft = pos.left;
        scroller.scrollTop = pos.top;
      }
      scrolledRef.current.clear();
      const rootView = document.getElementById("hubble-router-panel");
      if (rootView) {
        rootView.classList.remove("router-touring");
        rootView.style.removeProperty("--router-tour-room");
      }
      setOpen(false);
      context.onTourOpenChange?.(false);
      queueMicrotask(() => toggleRef.current?.focus());
    }, [context]);

    // Notify host page when tour opens/closes and ensure cleanup on unmount.
    const onTourOpenChangeRef = useRef(context.onTourOpenChange);
    onTourOpenChangeRef.current = context.onTourOpenChange;
    useEffect(() => {
      onTourOpenChangeRef.current?.(open);
    }, [open]);
    useEffect(() => {
      return () => {
        onTourOpenChangeRef.current?.(false);
      };
    }, []);

    const goTo = useCallback((nextIndex: number) => {
      const clamped = Math.max(0, Math.min(guide.stops.length - 1, nextIndex));
      setIndex(clamped);
    }, []);

    // Switch tab/view and run stop onEnter hooks (e.g. unfolding docked Levels) automatically.
    useEffect(() => {
      if (!open) return;
      if (stop.tab && context.tab !== stop.tab) context.openTab(stop.tab);
      if (stop.view && context.view !== stop.view) context.openView(stop.view);
      stop.onEnter?.(context);
    }, [open, stop, context]);

    // Move focus to Next when the tour opens.
    useEffect(() => {
      if (open) nextButtonRef.current?.focus({ preventScroll: true });
    }, [open]);

    // Cleanup .router-touring / --router-tour-room if unmounted while open.
    useEffect(() => {
      return () => {
        const rootView = document.getElementById("hubble-router-panel");
        if (rootView) {
          rootView.classList.remove("router-touring");
          rootView.style.removeProperty("--router-tour-room");
        }
      };
    }, []);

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

    // Position bottom card above the live footer bar, set scroll room, scroll targets into view, and align spotlight.
    useLayoutEffect(() => {
      if (!open) {
        setPlacement(EMPTY_PLACEMENT);
        return;
      }
      let brought = false;
      const update = () => {
        const footers = [
          ...document.querySelectorAll(
            ".router-action-bar, footer[data-hubble-strip='footer']",
          ),
        ].filter(isVisibleElement);
        const footerRect = footers.at(-1)?.getBoundingClientRect();
        const computedBottom =
          footerRect && footerRect.top > window.innerHeight / 2
            ? Math.round(window.innerHeight - footerRect.top + 8)
            : 12;
        setPanelBottom((prev) =>
          prev === computedBottom ? prev : computedBottom,
        );

        const panelEl = panelRef.current;
        if (panelEl) panelEl.style.bottom = `${String(computedBottom)}px`;
        const panelBox = panelEl?.getBoundingClientRect();
        const panelRect: MeasuredBox = panelBox
          ? {
              left: panelBox.left,
              top: panelBox.top,
              right: panelBox.right,
              bottom: panelBox.bottom,
            }
          : {
              left: Math.max(16, (window.innerWidth - 780) / 2),
              top: window.innerHeight - 220,
              right: Math.min(window.innerWidth - 16, (window.innerWidth + 780) / 2),
              bottom: window.innerHeight - computedBottom,
            };
        const panelTop = panelRect.top;
        const liveFooterTop =
          footerRect && footerRect.top > window.innerHeight / 2
            ? footerRect.top
            : null;

        const rootView = document.getElementById("hubble-router-panel");
        if (rootView) {
          rootView.classList.add("router-touring");
          const scrollerBottom = rootView.getBoundingClientRect().bottom;
          const room = Math.max(0, Math.round(scrollerBottom - panelTop + 24));
          rootView.style.setProperty("--router-tour-room", `${String(room)}px`);
        }

        const tabRow = document
          .querySelector(".router-tab-row")
          ?.getBoundingClientRect();
        const header = document
          .querySelector("header[data-hubble-page-header]")
          ?.getBoundingClientRect();
        const headerBottom = tabRow?.bottom ?? header?.bottom ?? 48;

        const nextStageTop = Math.round(headerBottom + 8);
        const nextStageBottom = Math.round(window.innerHeight - panelTop + 10);
        setStageBounds((prev) =>
          prev.top === nextStageTop && prev.bottom === nextStageBottom
            ? prev
            : { top: nextStageTop, bottom: nextStageBottom },
        );

        const currentStage = resolvedStageRef.current;
        if (currentStage && stageRef.current) {
          stageRef.current.style.top = `${String(nextStageTop)}px`;
          stageRef.current.style.bottom = `${String(nextStageBottom)}px`;
          anchorStageList(stageRef.current);
        }

        const targets = resolveMeasuredTargets(
          stop,
          currentStage,
          stageRef.current,
        );
        if (!brought && targets[0] && !currentStage) {
          brought = true;
          bringTargetIntoView(targets[0], panelTop, scrolledRef.current);
        }
        const tagRect = tagRef.current?.getBoundingClientRect();
        const nextPlacement = measureSpotlight(
          targets,
          panelRect,
          liveFooterTop,
          headerBottom,
          tagRect?.width || 140,
          tagRect?.height || 26,
          stop.prefer,
        );
        setPlacement((prev) =>
          prev.visible === nextPlacement.visible &&
          prev.clipPath === nextPlacement.clipPath &&
          prev.path === nextPlacement.path &&
          prev.tag.left === nextPlacement.tag.left &&
          prev.tag.top === nextPlacement.tag.top &&
          prev.spot.left === nextPlacement.spot.left &&
          prev.spot.top === nextPlacement.spot.top &&
          prev.spot.width === nextPlacement.spot.width &&
          prev.spot.height === nextPlacement.spot.height
            ? prev
            : nextPlacement,
        );
      };
      update();
      const timer = window.setInterval(update, 160);
      window.addEventListener("resize", update);
      return () => {
        window.clearInterval(timer);
        window.removeEventListener("resize", update);
      };
    }, [open, stop, context.tab, context.view]);

    const summary =
      typeof stop.summary === "function" ? stop.summary(context) : stop.summary;
    const statusText = stop.status?.(context) ?? "";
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
                {resolvedStage ? (
                  <StageExample
                    stage={resolvedStage}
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
                    {placement.path ? (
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
                                  placement.nudge
                                    .split(":")
                                    .map((part) => part.trim()),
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
                    ) : null}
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
                  style={{ bottom: panelBottom }}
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
                        aria-label={
                          stepDone ? "Done" : `Step ${String(stepIndex + 1)}`
                        }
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
                      {context.sampleDataActive ? (
                        <span
                          data-hubble-tag=""
                          data-tone="simulated"
                          data-hubble-tip="Read-only sample data shown while touring an unconfigured view. Nothing is saved or sent to any router."
                        >
                          Sample data
                        </span>
                      ) : null}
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
                    {stop.showMilestones ? (
                      <ul
                        className="router-tour-milestones"
                        aria-label="Setup checklist status"
                      >
                        {guide.steps
                          .filter((item) => typeof item.done === "function")
                          .map((item) => {
                            const done = item.done!(context) === true;
                            return (
                              <li key={item.id} data-done={String(done)}>
                                <span
                                  className="router-tour-milestone-dot"
                                  aria-hidden="true"
                                >
                                  {done ? (
                                    <svg
                                      width="10"
                                      height="10"
                                      viewBox="0 0 24 24"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="3"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                    >
                                      <path d="M20 6 9 17l-5-5" />
                                    </svg>
                                  ) : null}
                                </span>
                                <span>{item.title}</span>
                              </li>
                            );
                          })}
                      </ul>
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
