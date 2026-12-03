import { dragGraph, fitGraph, KEY_STEP, type GraphFit, type GraphRoom } from "./graph-fit.js";

/**
 * The timeline's grip on the page: drag it to make the timeline taller or shorter, click it or
 * press Enter on it to hide or show the graph, the arrow keys move it a step, Home and End go to
 * the smallest and the tallest. It works as the grip on HubDash's Variables panel does. The page
 * fits the timeline to its window whenever anything on it changes size (graph-fit.ts).
 *
 * A drag draws as it goes and is kept once, when it ends.
 */
export interface GraphGripOptions {
  /** The size the window keeps: undefined is the default. */
  get(): { height: number | undefined; hidden: boolean };
  /** Keeps a new size, or hides or shows the graph keeping its size. */
  set(hidden: boolean, height?: number): void;
  /** The timeline was drawn at a new size. */
  onFit?(fit: GraphFit): void;
}

const el = (id: string) => document.getElementById(id) as HTMLElement;
/** An element's height with its margins; nothing for one that isn't shown, whatever its margins say. */
const outer = (element: Element) => {
  const style = getComputedStyle(element);
  if (style.display === "none") return 0;
  return (element as HTMLElement).offsetHeight + parseFloat(style.marginTop) + parseFloat(style.marginBottom);
};

export function mountGraphGrip(options: GraphGripOptions) {
  const app = el("app");
  const work = app.querySelector<HTMLElement>(".work-area")!;
  const timeline = el("timeline");
  const grip = el("tl-grip");
  const toggle = el("graph-toggle");
  const body = el("tl-body");
  const legend = timeline.querySelector<HTMLElement>(".legend")!;
  const grid = el("device-grid") as HTMLTableElement;
  const empty = el("empty");
  /** A drag in progress: what it shows until it is kept. */
  let dragged: { hidden: boolean; height: number | undefined } | null = null;
  let fit: GraphFit | null = null;
  let frame = 0;

  /** What the window has room for, as the page is drawn now. */
  function measure(): GraphRoom {
    let others = 0;
    for (const child of app.children) if (child !== work && child !== timeline) others += outer(child);
    // Everything in the timeline but the bars and their controls, as they are drawn now.
    const shownBody = timeline.dataset.folded === "true" ? 0 : body.offsetHeight;
    const controls = outer(legend);
    const shownControls = timeline.dataset.folded !== "true" && timeline.dataset.controls !== "false" ? controls : 0;
    const folded = Math.max(0, timeline.offsetHeight - shownBody - shownControls);
    const head = grid.tHead?.offsetHeight ?? 0;
    const rows = grid.tBodies[0]?.rows;
    let listMin = head;
    for (let index = 0; index < Math.min(2, rows?.length ?? 0); index++) listMin += rows![index]!.offsetHeight;
    if (!empty.hidden) listMin = Math.max(listMin, empty.offsetTop + empty.offsetHeight + 12);
    return { room: app.clientHeight - others, folded, controls, listMin };
  }

  function wanted() {
    return dragged ?? options.get();
  }

  /** Draws the timeline at the size it wants, as far as this window has room for it. */
  function apply() {
    frame = 0;
    const room = measure();
    const want = wanted();
    const next = fitGraph(want.height, want.hidden, room);
    const before = fit;
    fit = next;
    timeline.dataset.folded = String(next.folded);
    timeline.dataset.controls = String(next.controls);
    timeline.dataset.squeezed = String(next.squeezed);
    body.style.height = `${next.chart}px`;
    grip.setAttribute("aria-valuemin", String(Math.round(room.folded)));
    grip.setAttribute("aria-valuemax", String(next.max));
    grip.setAttribute("aria-valuenow", String(Math.round(next.height)));
    grip.setAttribute("aria-valuetext", next.folded ? (next.squeezed ? "Graph hidden while the window is this short" : "Graph hidden") : `${Math.round(next.height)} pixels`);
    const title = next.squeezed
      ? "Make the window taller to show the graph"
      : `Drag to resize · click or press Enter to ${next.folded ? "show" : "hide"} the graph`;
    grip.title = title;
    toggle.setAttribute("aria-expanded", String(!next.folded));
    toggle.setAttribute("aria-label", next.folded ? "Show the graph" : "Hide the graph");
    toggle.title = next.squeezed ? "Make the window taller to show the graph" : next.folded ? "Show the graph" : "Hide the graph";
    toggle.setAttribute("aria-disabled", String(next.squeezed));
    if (!before || before.height !== next.height || before.folded !== next.folded || before.controls !== next.controls) options.onFit?.(next);
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(apply);
  }

  function setHidden(hidden: boolean) {
    if (fit?.squeezed) return;
    options.set(hidden);
    apply();
  }

  let suppressClick = false;
  let cancel: (() => void) | null = null;
  grip.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    suppressClick = false;
    cancel?.();
    const pointerId = event.pointerId;
    const startY = event.clientY;
    const room = measure();
    const start = fit?.height ?? room.folded;
    const startHidden = wanted().hidden;
    let dragging = false;
    grip.setPointerCapture?.(pointerId);
    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      const distance = startY - moveEvent.clientY;
      if (!dragging) {
        if (Math.abs(distance) < 4) return;
        suppressClick = true;
        // A hidden graph only opens upwards.
        if (startHidden && distance < 0) return;
        dragging = true;
        grip.dataset.dragging = "true";
      }
      const next = dragGraph(start + distance, room);
      dragged = next.hidden ? { hidden: true, height: options.get().height } : { hidden: false, height: next.height };
      apply();
    };
    const finish = (finishEvent: PointerEvent) => {
      if (finishEvent.pointerId === pointerId) cleanup();
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("blur", cleanup);
      delete grip.dataset.dragging;
      if (cancel === cleanup) cancel = null;
      const kept = dragged;
      dragged = null;
      if (kept) options.set(kept.hidden, kept.height);
      apply();
    };
    cancel = cleanup;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("blur", cleanup);
  });
  grip.addEventListener("click", () => {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    setHidden(!wanted().hidden);
  });
  grip.addEventListener("keydown", (event) => {
    const hidden = wanted().hidden;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setHidden(!hidden);
      return;
    }
    if (!fit || fit.squeezed) return;
    if (hidden) {
      // Up opens the graph at its size, End at the tallest, as on the Variables panel.
      if (event.key !== "ArrowUp" && event.key !== "End") return;
      event.preventDefault();
      if (event.key === "End") options.set(false, fit.max);
      else options.set(false);
      apply();
      return;
    }
    const next =
      event.key === "ArrowUp" ? fit.height + KEY_STEP : event.key === "ArrowDown" ? fit.height - KEY_STEP : event.key === "Home" ? fit.min : event.key === "End" ? fit.max : null;
    if (next === null) return;
    event.preventDefault();
    // Down from the smallest hides the graph, as dragging it there does.
    if (event.key === "ArrowDown" && fit.height <= fit.min) return setHidden(true);
    options.set(false, Math.min(Math.max(next, fit.min), fit.max));
    apply();
  });
  toggle.addEventListener("click", () => setHidden(!wanted().hidden));

  // Anything that changes size on the page changes the room the timeline has.
  const watch = new ResizeObserver(schedule);
  watch.observe(app);
  for (const child of app.children) if (child !== timeline && child !== work) watch.observe(child);
  watch.observe(legend);
  watch.observe(grid);
  watch.observe(empty);
  apply();

  return {
    /** The size drawn now. */
    fit: () => fit!,
    /** Fits the timeline again, after something it can't see changed. */
    refresh: schedule,
    dispose() {
      cancel?.();
      watch.disconnect();
      cancelAnimationFrame(frame);
    },
  };
}
