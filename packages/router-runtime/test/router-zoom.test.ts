import { describe, expect, it } from "vitest";
import {
  ROUTER_ZOOM_LEVELS,
  routerZoom,
  stepRouterZoom,
} from "../src/frontend/router-zoom.js";

describe("Router zoom", () => {
  it("steps through the levels the backend saves, and stops at each end", () => {
    expect(ROUTER_ZOOM_LEVELS).toEqual([75, 90, 100, 110, 125, 150]);
    expect(stepRouterZoom(100, "decrease")).toBe(90);
    expect(stepRouterZoom(90, "decrease")).toBe(75);
    expect(stepRouterZoom(75, "decrease")).toBe(75);
    expect(stepRouterZoom(125, "increase")).toBe(150);
    expect(stepRouterZoom(150, "increase")).toBe(150);
  });

  it("opens at a saved level, and at 100% for anything else", () => {
    expect(routerZoom(125)).toBe(125);
    expect(routerZoom(80)).toBe(100);
    expect(routerZoom("big")).toBe(100);
    expect(routerZoom(undefined)).toBe(100);
  });
});
