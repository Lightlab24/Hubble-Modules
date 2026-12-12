import type { Series } from "./history.js";
import { colorFor, colorsOf, formatMs, roundScale, SCALE_MIN_MS, type Bands, type Colors } from "./model.js";

/**
 * The ping timeline for one device, drawn on a canvas. Pinch (or Ctrl and the
 * wheel) zooms the time scale around the pointer, two fingers or a drag move
 * through time, and it follows the present until it is moved away from it.
 * Dragging the ms numbers sets the height scale to any value, the number under
 * the pointer staying under it; pinching there changes it smoothly. A bar taller
 * than a set scale is cut off at the top with a light cap. Bars take the colour
 * of their answer time's band.
 */
export const MIN_SPAN_MS = 10_000;
export const MAX_SPAN_MS = 24 * 60 * 60 * 1000;
const LEFT = 44;
const RIGHT = 8;
const TOP = 8;
const BOTTOM = 22;
/** The widest a bar gets. Zooming in stops where one ping would be wider than this. */
export const MAX_BAR = 2;
/** How much of its slot a bar fills; the rest is the hairline between it and the next. */
const BAR_FILL = 0.78;
const TICK_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10_800, 21_600].map((seconds) => seconds * 1000);

export interface TimelineWindow {
  from: number;
  to: number;
  points: number;
}
export interface TimelineOptions {
  readonly canvas: HTMLCanvasElement;
  /** The stretch of time on show changed, so fresh results are wanted. */
  onWindow(): void;
  /** What is under the pointer, or null when it leaves. */
  onHover(text: string | null): void;
  /** Whether the timeline follows the present changed. */
  onFollow(following: boolean): void;
  /**
   * Dragging or pinching the ms numbers asked for this scale; null is Auto. `done` is false while
   * the gesture goes on, so only its end is saved.
   */
  onScale(ms: number | null, done: boolean): void;
  /** The top of the scale on screen changed, Auto or not. */
  onTop?(ms: number): void;
  readonly now?: () => number;
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
/** How long a pinch over the ms numbers has to rest before its scale is saved. */
const PINCH_SETTLE_MS = 350;
/** The height of the cap on a bar that goes past the top of the scale. */
const CAP = 3;
const HINT = "Drag the numbers to set the scale · double-click for Auto";
/** The most ms gridlines, on a timeline of the size it always had. */
const MOST_LINES = 5;
/** The least room between two ms gridlines, so their numbers never touch on a small timeline. */
const LINE_ROOM = 30;
/** The gap between the ms gridlines: a round number that gives about `lines` of them. */
export function tickStep(top: number, lines = MOST_LINES) {
  const raw = top / lines;
  const power = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9)));
  for (const step of [1, 2, 2.5, 5]) if (raw <= step * power) return step * power;
  return 10 * power;
}
/** The round number at or above a value, on a 1, 2, 4, 5, 8 sequence, without float dust (0.4, not 0.4000000000000001). */
export function niceCeiling(value: number) {
  const power = 10 ** Math.floor(Math.log10(Math.max(value, 1e-9)));
  for (const step of [1, 2, 4, 5, 8, 10]) if (value <= Number((step * power).toPrecision(6))) return Number((step * power).toPrecision(6));
  return Number((10 * power).toPrecision(6));
}

/** Auto puts the top of the scale at this many times the average answer. */
export const AUTO_TIMES_AVERAGE = 4;
/**
 * Auto's top of the scale for answers that averaged `average` ms: the round number at or above four
 * times it, so a usual answer sits about a fifth of the way up and a fast device's bars stay low. A
 * spike far over that stops at the top with a light cap; hovering it still gives its time. Nothing
 * answered (null) is 1 ms. The alert limit no longer raises it; its line shows when it is in range.
 *
 * Until 0.3.0 Auto fitted the tallest bar on show, at least 1 ms: a device answering in 0.6 ms
 * filled most of the graph, and one spike flattened everything else. Asked for Dec 6, 2026: "auto
 * should auto size to what ever the average is, it puts stuff that is super low up really high".
 */
export function autoTop(average: number | null): number {
  if (average === null || !(average > 0)) return 1;
  return niceCeiling(Math.max(average * AUTO_TIMES_AVERAGE, SCALE_MIN_MS));
}
/** The round number on the same 1, 2, 4, 5, 8 sequence just under `top`. */
function roundBelow(top: number) {
  const power = 10 ** Math.floor(Math.log10(top) + 1e-9);
  for (const step of [8, 5, 4, 2, 1]) if (Number((step * power).toPrecision(6)) < top * (1 - 1e-9)) return Number((step * power).toPrecision(6));
  return Number((0.8 * power).toPrecision(6));
}
/** How far under the next round number down four times the average has to go before Auto falls to it. */
const AUTO_FALL = 0.85;
/**
 * Auto's top kept steady from one drawing to the next: it rises as soon as four times the average
 * goes over the top on show, and falls only once that is clearly under the next round number down.
 * An average sitting on a boundary (1.0 ms is 4 ms one ping and 5 ms the next) never rescales the
 * graph with every ping. With nothing answered it stays where it was.
 */
export function steadyAutoTop(average: number | null, kept: number | null): number {
  if (average === null || !(average > 0)) return kept ?? autoTop(null);
  const next = autoTop(average);
  if (kept === null) return next;
  const wanted = Math.max(average * AUTO_TIMES_AVERAGE, SCALE_MIN_MS);
  if (wanted > kept) return next;
  return wanted <= roundBelow(kept) * AUTO_FALL ? next : kept;
}
/**
 * The average answer time over a series' bins that overlap [from, to), each bin's average weighted
 * by the pings answered in it; null when none answered.
 */
export function averageAnswer(series: Series, from = -Infinity, to = Infinity): number | null {
  let sum = 0;
  let answered = 0;
  for (let index = 0; index < series.sent.length; index++) {
    const start = series.from + index * series.stepMs;
    if (start + series.stepMs <= from || start >= to) continue;
    const average = series.avg[index];
    const count = (series.sent[index] ?? 0) - (series.lost[index] ?? 0);
    if (average === null || average === undefined || count <= 0) continue;
    sum += average * count;
    answered += count;
  }
  return answered ? sum / answered : null;
}

/**
 * Where a bin's bar goes: its colour and how much of the height it takes.
 * A bin with any lost ping is a full-height purple bar, so every loss looks the same
 * whether the bar holds one ping or several.
 */
export function barOf(series: Series, index: number): { value: number | null; partLost: boolean } | null {
  const sent = series.sent[index] ?? 0;
  if (!sent) return null;
  const lost = series.lost[index] ?? 0;
  const worst = series.max[index] ?? null;
  if (lost > 0 || worst === null) return { value: null, partLost: lost < sent };
  return { value: worst, partLost: false };
}
/** A bar's colour: its band's, or the no-answer colour when a ping was lost. */
const paintOf = (colors: Colors, value: number | null) => (value === null ? colors.lost : colorFor(colors, value));

export function drawStrip(canvas: HTMLCanvasElement, series: Series | undefined, limit: number | null, bands?: Bands) {
  const ratio = window.devicePixelRatio || 1;
  const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
  const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return;
  context.clearRect(0, 0, width, height);
  if (!series) return;
  const paints = colorsOf(bands, limit);
  const count = series.sent.length;
  // The same Auto as the timeline's, over the strip's own stretch of time, kept steady on the canvas.
  const kept = Number(canvas.dataset.autoTop) || null;
  const top = steadyAutoTop(averageAnswer(series), kept);
  canvas.dataset.autoTop = String(top);
  const step = width / count;
  const capped: number[] = [];
  for (let index = 0; index < count; index++) {
    const bar = barOf(series, index);
    if (!bar) continue;
    const barHeight = bar.value === null ? height : clamp((bar.value / top) * height, 2 * ratio, height);
    context.fillStyle = paintOf(paints, bar.value);
    context.fillRect(index * step, height - barHeight, Math.max(1, step * 0.8), barHeight);
    if (bar.value !== null && bar.value > top) capped.push(index * step, Math.max(1, step * 0.8));
  }
  // A bar past the top ends in a light cap, as on the timeline: Hubble's strong text, read only when a bar is capped.
  if (!capped.length) return;
  context.fillStyle = getComputedStyle(canvas).getPropertyValue("--hubble-text-strong").trim() || "#f4f4f4";
  for (let index = 0; index < capped.length; index += 2) context.fillRect(capped[index]!, 0, capped[index + 1]!, Math.max(1, Math.round(ratio)));
}

export function createTimeline(options: TimelineOptions) {
  const { canvas } = options;
  const clock = options.now ?? Date.now;
  let spanMs = 600_000;
  let pingMs = 1000;
  /** The right edge of the view, or null while it follows the present. */
  let end: number | null = null;
  let series: Series | undefined;
  let limit: number | null = null;
  /** The answer time at the top of the scale the user chose, or null for Auto. */
  let scaleMs: number | null = null;
  /** The top of the scale as last drawn, Auto or not. */
  let drawnTop = 1;
  /** Auto's top as last drawn, kept steady; null while a scale is set, or once the device or Show last changes. */
  let autoKept: number | null = null;
  /** The device on show, so Auto starts again for another one. */
  let device: string | undefined;
  /** The user's times for the bar colours, or undefined to follow the alert limit. */
  let userBands: Bands | undefined;
  let pinchTimer: ReturnType<typeof setTimeout> | undefined;
  /** A drag on the ms numbers: the answer time that was under the pointer when it began. */
  let scaleDrag: { value: number; pointerId: number } | undefined;
  let dragging: { x: number; end: number } | undefined;
  /**
   * A Show last choice that is waiting for its own results. The view keeps the old stretch and its
   * bars until they arrive, then both change in one frame, so nothing is drawn at the wrong scale.
   */
  let pending: { spanMs: number; timer: ReturnType<typeof setTimeout> } | undefined;
  /** A pinch or scroll has set a stretch of its own since the last Show last choice. */
  let zoomed = false;
  let frame = 0;

  const plotWidth = () => Math.max(50, canvas.clientWidth - LEFT - RIGHT);
  const right = () => end ?? clock();
  /** The shortest stretch the view can show: bars touch, so any closer and one ping would be a wide block. */
  const minSpan = () => Math.max(MIN_SPAN_MS, (plotWidth() / MAX_BAR) * pingMs);

  function setEnd(next: number) {
    const now = clock();
    const before = end;
    // Within a bar's width of the present counts as the present, so it starts following again.
    end = next >= now - spanMs / plotWidth() ? null : Math.max(next, now - MAX_SPAN_MS + spanMs);
    if ((before === null) !== (end === null)) options.onFollow(end === null);
  }

  function changed() {
    // What was under the pointer has moved away.
    options.onHover(null);
    schedule();
    options.onWindow();
  }

  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      draw();
    });
  }

  function draw() {
    const ratio = window.devicePixelRatio || 1;
    const cssWidth = canvas.clientWidth;
    const cssHeight = canvas.clientHeight;
    const width = Math.max(1, Math.round(cssWidth * ratio));
    const height = Math.max(1, Math.round(cssHeight * ratio));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, cssWidth, cssHeight);
    // A hidden graph has nothing to draw until it shows again.
    if (cssWidth <= LEFT + RIGHT || cssHeight <= TOP + BOTTOM) return;
    const style = getComputedStyle(canvas);
    const color = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
    const tones = { warn: color("--ping-warn", "#dfbc72") };
    const paints = colorsOf(userBands, limit);
    const quiet = color("--hubble-text-secondary", "#b2b2b2");
    const line = color("--hubble-line", "#262626");
    const font = color("--hubble-font", "system-ui");
    const to = right();
    const from = to - spanMs;
    const width_ = plotWidth();
    const plotHeight = cssHeight - TOP - BOTTOM;
    const xOf = (time: number) => LEFT + ((time - from) / spanMs) * width_;

    // A set scale, or Auto: four times the average answer on show (autoTop), kept steady while the
    // same device and stretch of time are on show (steadyAutoTop).
    if (scaleMs !== null) autoKept = null;
    else autoKept = steadyAutoTop(series ? averageAnswer(series, from, to) : null, autoKept);
    const top = scaleMs ?? autoKept!;
    if (top !== drawnTop) {
      drawnTop = top;
      options.onTop?.(top);
    }
    const yOf = (value: number) => TOP + plotHeight - (Math.min(value, top) / top) * plotHeight;

    context.font = `11px ${font}`;
    context.textBaseline = "middle";
    context.lineWidth = 1;
    // Gridlines at round numbers; a set scale's own top, if it isn't one, gets a line without a number.
    // A small timeline has room for fewer lines; the smallest numbers only its bottom and its top.
    const lines = Math.min(MOST_LINES, Math.floor(plotHeight / LINE_ROOM));
    const gap = tickStep(top, Math.max(1, lines));
    const ticks: (number | null)[] = [];
    if (lines < 2) ticks.push(0, Number(top.toPrecision(6)));
    else {
      for (let step = 0; step * gap <= top * 1.0001; step++) ticks.push(Number((step * gap).toPrecision(6)));
      if (top - (ticks.at(-1) as number) > gap * 0.25) ticks.push(null);
    }
    for (const value of ticks) {
      const y = Math.round(yOf(value ?? top)) + 0.5;
      context.strokeStyle = line;
      context.beginPath();
      context.moveTo(LEFT, y);
      context.lineTo(LEFT + width_, y);
      context.stroke();
      if (value === null) continue;
      context.fillStyle = quiet;
      context.textAlign = "right";
      context.fillText(String(value), LEFT - 8, y);
    }
    context.font = `10px ${font}`;
    context.fillText("ms", LEFT - 8, cssHeight - 8);

    if (series) {
      context.save();
      context.beginPath();
      context.rect(LEFT, TOP, width_, plotHeight);
      context.clip();
      const barWidth = (series.stepMs / spanMs) * width_;
      const capped: number[] = [];
      for (let index = 0; index < series.sent.length; index++) {
        const bar = barOf(series, index);
        if (!bar) continue;
        const x = xOf(series.from + index * series.stepMs);
        if (x + barWidth < LEFT || x > LEFT + width_) continue;
        // Dense thin bars with a hairline between them, as in the approved mockup.
        const drawn = Math.max(1, barWidth * BAR_FILL);
        context.fillStyle = paintOf(paints, bar.value);
        if (bar.value === null) {
          context.globalAlpha = 0.8;
          context.fillRect(x, TOP, Math.max(1, barWidth), plotHeight);
          context.globalAlpha = 1;
          continue;
        }
        const y = Math.min(yOf(bar.value), TOP + plotHeight - 1);
        context.fillRect(x, y, drawn, TOP + plotHeight - y);
        if (bar.value > top) capped.push(x, drawn);
      }
      // A bar cut off by the scale ends in a light cap, so it never reads as the real height.
      context.fillStyle = color("--hubble-text-strong", "#f4f4f4");
      for (let index = 0; index < capped.length; index += 2) context.fillRect(capped[index]!, TOP, capped[index + 1]!, CAP);
      context.restore();
    }

    if (limit !== null && limit <= top) {
      const y = Math.round(yOf(limit)) + 0.5;
      context.strokeStyle = tones.warn;
      context.setLineDash([5, 4]);
      context.beginPath();
      context.moveTo(LEFT, y);
      context.lineTo(LEFT + width_, y);
      context.stroke();
      context.setLineDash([]);
      const label = `Alert over ${limit} ms`;
      context.font = `11px ${font}`;
      context.textAlign = "left";
      const labelWidth = context.measureText(label).width;
      context.fillStyle = color("--hubble-bar", "#131313");
      context.globalAlpha = 0.9;
      context.fillRect(LEFT + 6, y - 20, labelWidth + 10, 16);
      context.globalAlpha = 1;
      context.fillStyle = tones.warn;
      context.fillText(label, LEFT + 11, y - 12);
    }

    // Time marks: the step that gives about six across the view.
    const tick = TICK_STEPS.find((step) => spanMs / step <= 7) ?? TICK_STEPS.at(-1)!;
    const offset = new Date(to).getTimezoneOffset() * 60_000;
    const withSeconds = tick < 60_000;
    context.font = `11px ${font}`;
    context.fillStyle = quiet;
    context.textBaseline = "alphabetic";
    for (let time = Math.ceil((from - offset) / tick) * tick + offset; time <= to; time += tick) {
      const x = xOf(time);
      const text = new Date(time).toLocaleTimeString([], withSeconds ? { hour: "numeric", minute: "2-digit", second: "2-digit" } : { hour: "numeric", minute: "2-digit" });
      const half = context.measureText(text).width / 2;
      context.textAlign = "center";
      context.strokeStyle = line;
      context.beginPath();
      context.moveTo(Math.round(x) + 0.5, TOP + plotHeight);
      context.lineTo(Math.round(x) + 0.5, TOP + plotHeight + 4);
      context.stroke();
      context.fillText(text, clamp(x, LEFT + half, LEFT + width_ - half), cssHeight - 5);
    }
  }

  /** Makes a waiting Show last choice the view. */
  function commit() {
    if (!pending) return;
    clearTimeout(pending.timer);
    spanMs = pending.spanMs;
    pending = undefined;
    // Another stretch of time has an average of its own.
    autoKept = null;
    const was = end;
    end = null;
    if (was !== null) options.onFollow(true);
    schedule();
  }

  function zoomAbout(fraction: number, factor: number) {
    // A pinch or a scroll is about what is on screen now, so a waiting choice takes effect first.
    commit();
    const to = right();
    const at = to - spanMs + fraction * spanMs;
    const next = clamp(spanMs * factor, minSpan(), MAX_SPAN_MS);
    if (next === spanMs) return;
    spanMs = next;
    zoomed = true;
    setEnd(at + (1 - fraction) * next);
    changed();
  }
  function panBy(ms: number) {
    if (!ms) return;
    commit();
    setEnd(right() + ms);
    changed();
  }
  /** Whether a point is over the ms numbers left of the bars. */
  const overNumbers = (clientX: number) => clientX - canvas.getBoundingClientRect().left < LEFT;
  /** Sets the scale from a gesture; the gesture's end saves it. */
  function scaleTo(ms: number | null, done: boolean) {
    const next = ms === null ? null : roundScale(ms);
    if (next !== scaleMs) {
      scaleMs = next;
      schedule();
    }
    options.onScale(next, done);
  }
  /** A pinch over the ms numbers: apart makes the bars taller (a smaller scale), together shorter. */
  function pinchScale(deltaY: number) {
    scaleTo((scaleMs ?? drawnTop) * Math.exp(deltaY * 0.01), false);
    clearTimeout(pinchTimer);
    pinchTimer = setTimeout(() => {
      pinchTimer = undefined;
      options.onScale(scaleMs, true);
    }, PINCH_SETTLE_MS);
  }
  /** The answer time at a height on the chart, at the scale on screen. */
  const valueAt = (clientY: number) => {
    const plotHeight = canvas.clientHeight - TOP - BOTTOM;
    const fromBottom = TOP + plotHeight - (clientY - canvas.getBoundingClientRect().top);
    return (clamp(fromBottom, 0, plotHeight) / plotHeight) * drawnTop;
  };
  const fractionAt = (clientX: number) => clamp((clientX - canvas.getBoundingClientRect().left - LEFT) / plotWidth(), 0, 1);

  const controller = new AbortController();
  const listen = { signal: controller.signal };
  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      // A trackpad pinch arrives as a wheel event with Ctrl held.
      if (event.ctrlKey && overNumbers(event.clientX)) pinchScale(event.deltaY);
      else if (event.ctrlKey) zoomAbout(fractionAt(event.clientX), Math.exp(event.deltaY * 0.01));
      else {
        const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
        panBy(delta * (spanMs / plotWidth()) * (event.deltaMode === 1 ? 16 : 1));
      }
    },
    { ...listen, passive: false },
  );
  canvas.addEventListener(
    "pointerdown",
    (event) => {
      if (event.button !== 0) return;
      if (overNumbers(event.clientX)) {
        // Grab the number under the pointer; the scale follows so that number stays under it.
        const value = valueAt(event.clientY);
        if (value <= drawnTop * 0.02) return;
        scaleDrag = { value, pointerId: event.pointerId };
        canvas.setPointerCapture(event.pointerId);
        return;
      }
      dragging = { x: event.clientX, end: right() };
      canvas.setPointerCapture(event.pointerId);
    },
    listen,
  );
  canvas.addEventListener(
    "pointermove",
    (event) => {
      if (scaleDrag) {
        const plotHeight = canvas.clientHeight - TOP - BOTTOM;
        const fromBottom = TOP + plotHeight - (event.clientY - canvas.getBoundingClientRect().top);
        // Near the bottom the scale would race off; stop at a twentieth of the height.
        scaleTo((scaleDrag.value * plotHeight) / Math.max(fromBottom, plotHeight / 20), false);
        return;
      }
      if (dragging) {
        setEnd(dragging.end - (event.clientX - dragging.x) * (spanMs / plotWidth()));
        changed();
        return;
      }
      const numbers = overNumbers(event.clientX);
      canvas.style.cursor = numbers ? "ns-resize" : "";
      if (numbers) {
        options.onHover(HINT);
        return;
      }
      if (!series) return;
      const time = right() - spanMs + fractionAt(event.clientX) * spanMs;
      const index = Math.floor((time - series.from) / series.stepMs);
      const bar = index >= 0 && index < series.sent.length ? barOf(series, index) : null;
      const when = new Date(series.from + Math.max(0, index) * series.stepMs).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
      if (!bar) options.onHover(`${when} · no pings`);
      else if (bar.value === null) options.onHover(`${when} · ${bar.partLost ? `${series.lost[index]} of ${series.sent[index]} pings lost` : "no answer"}`);
      else options.onHover(`${when} · ${formatMs(bar.value)}${bar.value > drawnTop ? " · past the top of the scale" : ""}`);
    },
    listen,
  );
  const release = (event: PointerEvent) => {
    if (scaleDrag && scaleDrag.pointerId === event.pointerId) {
      scaleDrag = undefined;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      options.onScale(scaleMs, true);
      return;
    }
    if (!dragging) return;
    dragging = undefined;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  };
  canvas.addEventListener("pointerup", release, listen);
  canvas.addEventListener("pointercancel", release, listen);
  canvas.addEventListener("pointerleave", () => options.onHover(null), listen);
  canvas.addEventListener(
    "dblclick",
    (event) => {
      if (!overNumbers(event.clientX) || scaleMs === null) return;
      scaleTo(null, true);
    },
    listen,
  );
  canvas.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "ArrowLeft") panBy(-spanMs / 10);
      else if (event.key === "ArrowRight") panBy(spanMs / 10);
      else if (event.key === "+" || event.key === "=") zoomAbout(1, 0.8);
      else if (event.key === "-") zoomAbout(1, 1.25);
      else if (event.key === "End") api.backToNow();
      else return;
      event.preventDefault();
    },
    listen,
  );
  const resized = new ResizeObserver(() => schedule());
  resized.observe(canvas);

  const api = {
    /** The stretch of time to ask the worker for. */
    window(): TimelineWindow {
      // A waiting Show last choice asks for the stretch it is about to show.
      const span = pending?.spanMs ?? spanMs;
      const to = pending ? clock() : right();
      // A little past each edge, so a small move has something to show before the next answer arrives.
      return { from: to - span * 1.25, to: to + span * 0.25, points: Math.round(plotWidth() / 2) * 1.5 };
    },
    /** The ping time, which sets how far in the view can zoom. */
    setPingTime(ms: number) {
      if (ms === pingMs) return;
      pingMs = ms;
      if (spanMs < minSpan()) {
        spanMs = minSpan();
        changed();
      }
    },
    following: () => end === null,
    /** The saved scale: the answer time at the top, or null for Auto. */
    setScale(ms: number | null) {
      // A gesture in progress owns the scale until it ends.
      if (ms === scaleMs || scaleDrag || pinchTimer) return;
      scaleMs = ms;
      schedule();
    },
    /** The top of the scale on screen, which is Auto's choice while no scale is set. */
    top: () => drawnTop,
    /** The device the timeline shows: another one starts Auto again from its own average. */
    setDevice(id: string | undefined) {
      if (id === device) return;
      device = id;
      autoKept = null;
    },
    setBands(bands: Bands | undefined) {
      if (JSON.stringify(bands) === JSON.stringify(userBands)) return;
      userBands = bands;
      schedule();
    },
    spanMs: () => spanMs,
    /** Whether the stretch on show came from a pinch, not from the last Show last choice. */
    zoomed: () => zoomed,
    /**
     * New results to draw. `forWindow` says they answer the newest window(), which is what lets a
     * waiting Show last choice take effect together with them.
     */
    setData(next: Series | undefined, nextLimit: number | null, forWindow = false) {
      series = next;
      limit = nextLimit;
      if (forWindow) commit();
      schedule();
    },
    /** Shows the last `ms` up to the present, once its results arrive or after half a second. */
    showLast(ms: number, now = false) {
      if (pending) clearTimeout(pending.timer);
      zoomed = false;
      pending = { spanMs: clamp(ms, minSpan(), MAX_SPAN_MS), timer: setTimeout(commit, 500) };
      if (now) commit();
      options.onHover(null);
      options.onWindow();
    },
    backToNow() {
      if (end === null) return;
      end = null;
      options.onFollow(true);
      changed();
    },
    /** Called as time passes, so a view that follows the present keeps moving. */
    tick: () => {
      if (end === null) schedule();
    },
    dispose() {
      if (pending) clearTimeout(pending.timer);
      clearTimeout(pinchTimer);
      controller.abort();
      resized.disconnect();
      cancelAnimationFrame(frame);
    },
  };
  return api;
}
