import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { focusPinnedStrip } from "../src/frontend/pinned-strip.js";

/*
 * The staging strip is pinned to the page's bottom edge, and the page's scroll-padding-bottom is
 * the strip's own height. A plain focus() on the strip asks the browser to bring it above itself,
 * which it cannot, so the page scrolled toward its end after Take, Clear selection or Clear staged
 * in a short window (0 to 140px at 420x280 in the KUMO preview). The page itself is measured in the
 * router previews; these keep the strip's focus from scrolling.
 */

it("focuses the pinned strip without scrolling the page", () => {
  const focus = vi.fn();
  focusPinnedStrip({ focus } as unknown as HTMLElement);
  expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  expect(() => focusPinnedStrip(null)).not.toThrow();
});

it("focuses the staging strip only through focusPinnedStrip", () => {
  const view = readFileSync(
    new URL("../src/frontend/RouterView.tsx", import.meta.url),
    "utf8",
  );
  expect(view).not.toMatch(/actionBarRef\.current\??\.focus\(/);
  expect(view).not.toMatch(/"\.router-action-bar"\)\??\.focus\(/);
  expect(view.match(/focusPinnedStrip\(/g)?.length).toBe(3);
});
