import { describe, expect, it } from "vitest";
import type { Series } from "../src/history.js";
import { AUTO_TIMES_AVERAGE, autoTop, averageAnswer, niceCeiling, steadyAutoTop } from "../src/timeline.js";

/** A series of one-second bins: each entry is an answer time, or null for a lost ping. */
function series(answers: (number | null)[], from = 0): Series {
  return {
    from,
    stepMs: 1000,
    sent: answers.map(() => 1),
    lost: answers.map((answer) => (answer === null ? 1 : 0)),
    avg: answers.map((answer) => answer),
    max: answers.map((answer) => answer),
  };
}

describe("Auto's top of the timeline", () => {
  it("is the round number at or above four times the average answer", () => {
    expect(AUTO_TIMES_AVERAGE).toBe(4);
    expect(autoTop(0.6)).toBe(4);
    expect(autoTop(0.3)).toBe(2);
    expect(autoTop(1.25)).toBe(5);
    expect(autoTop(10)).toBe(40);
    expect(autoTop(30)).toBe(200);
  });

  it("keeps a fast device's bars low instead of filling the graph", () => {
    // Until 0.3.0 Auto fitted the tallest bar, at least 1 ms: these answers filled 70% to 100% of it.
    const fast = series([0.5, 0.6, 0.7, 0.6, 0.55, 0.65]);
    const top = autoTop(averageAnswer(fast));
    expect(top).toBe(4);
    for (const answer of fast.max) expect(answer! / top).toBeLessThan(0.2);
  });

  it("keeps the usual answers readable when one spike comes in, which stops at the top", () => {
    const spiky = series([...Array.from({ length: 59 }, () => 0.5), 30]);
    const top = autoTop(averageAnswer(spiky));
    // The average is just under 1 ms, so the top is 4 ms and the 30 ms spike is capped there.
    expect(top).toBe(4);
    expect(30).toBeGreaterThan(top);
  });

  it("is 1 ms when nothing answered, and never under 0.1 ms", () => {
    expect(autoTop(null)).toBe(1);
    expect(autoTop(averageAnswer(series([null, null])))).toBe(1);
    expect(autoTop(0.004)).toBe(0.1);
  });

  it("rounds without float dust", () => {
    expect(niceCeiling(0.35)).toBe(0.4);
    expect(niceCeiling(0.7)).toBe(0.8);
    expect(niceCeiling(2.4)).toBe(4);
    expect(niceCeiling(80)).toBe(80);
    expect(niceCeiling(81)).toBe(100);
  });
});

describe("Auto kept steady from one drawing to the next", () => {
  it("rises as soon as four times the average goes over the top", () => {
    expect(steadyAutoTop(1, null)).toBe(4);
    expect(steadyAutoTop(1.01, 4)).toBe(5);
    expect(steadyAutoTop(3, 5)).toBe(20);
  });

  it("doesn't flip back and forth while the average sits on a boundary", () => {
    // 1.0 ms is 4 ms and 1.01 ms is 5 ms; once at 5 it stays there through the wobble.
    let top = steadyAutoTop(1.01, null);
    for (const average of [0.99, 1.0, 1.02, 0.97, 1.01, 0.95]) top = steadyAutoTop(average, top);
    expect(top).toBe(5);
  });

  it("falls once four times the average is clearly under the next round number down", () => {
    // Under 5 the next round number is 4; 85% of that is 3.4, an average of 0.85 ms.
    expect(steadyAutoTop(0.86, 5)).toBe(5);
    expect(steadyAutoTop(0.84, 5)).toBe(4);
    // A much faster device goes straight to its own top.
    expect(steadyAutoTop(0.3, 20)).toBe(2);
    expect(steadyAutoTop(0.2, 1)).toBe(1);
    expect(steadyAutoTop(0.15, 1)).toBe(0.8);
  });

  it("stays where it was while nothing answers, and starts at 1 ms with nothing kept", () => {
    expect(steadyAutoTop(null, 5)).toBe(5);
    expect(steadyAutoTop(null, null)).toBe(1);
  });
});

describe("the average answer on show", () => {
  it("weights each bin by the pings answered in it, and leaves out lost pings", () => {
    const bins: Series = { from: 0, stepMs: 1000, sent: [4, 1, 2], lost: [0, 0, 2], avg: [1, 6, null], max: [2, 6, null] };
    expect(averageAnswer(bins)).toBe(2);
  });

  it("counts only the bins in the stretch of time on show", () => {
    const bins = series([100, 1, 1, 1, 100], 0);
    expect(averageAnswer(bins, 1000, 4000)).toBe(1);
    // A bin that starts before the stretch but reaches into it is on show.
    expect(averageAnswer(bins, 500, 4000)).toBe(25.75);
  });

  it("is null when no ping was answered", () => {
    expect(averageAnswer(series([]))).toBeNull();
    expect(averageAnswer(series([null]))).toBeNull();
  });
});
