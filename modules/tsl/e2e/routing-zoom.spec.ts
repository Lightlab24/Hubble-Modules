import { test, expect, type APIRequestContext, type FrameLocator, type Page } from "@playwright/test";

// The Routing sheet pans and zooms as the Button Matrix does (owner decision 17, December 11, 2026):
// Hubble's zoom control (−, the percentage, +) in the toolbar, a pinch or Control-scroll about the
// pointer, a pan that stops at the sheet's end, and the zoom kept on this Mac under the sheet's
// name. Real input goes to the built page in the sandboxed frame Hubble gives it, against the real
// backend in tools/preview.ts. Nothing here reaches a real switcher or router.
//
// The preview's wrapper does not keep a zoom, so the top page here plays HubDash's side of it
// (module-sheet-zoom.ts in Hubble): it answers the frame's read and keeps what the frame tells it.
// It can also scroll, so a pan that carried on past the sheet would move it.

test.use({ viewport: { width: 1100, height: 560 } });

async function open(page: Page, request: APIRequestContext): Promise<FrameLocator> {
  expect((await request.post("/__reset", { data: {} })).ok()).toBe(true);
  await page.addInitScript(() => {
    if (window !== window.top) return;
    window.addEventListener("message", (event) => {
      const data = event.data as { type?: unknown; read?: unknown; sheet?: unknown; ratio?: unknown } | null;
      if (!data || data.type !== "hubble.module.spreadsheet.zoom.v1") return;
      const kept = JSON.parse(localStorage.getItem("routing-zoom") || "{}") as Record<string, number>;
      if (data.read === true) {
        event.ports[0]?.postMessage({ zooms: kept });
        event.ports[0]?.close();
        return;
      }
      if (typeof data.sheet !== "string" || typeof data.ratio !== "number") return;
      if (Math.abs(data.ratio - 1) < 1e-9) delete kept[data.sheet];
      else kept[data.sheet] = data.ratio;
      localStorage.setItem("routing-zoom", JSON.stringify(kept));
    });
    addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = "html,body{overflow:auto!important;height:auto!important}iframe{height:560px!important}body::after{content:'';display:block;height:1200px}";
      document.head.append(style);
    });
  });
  await page.goto("/");
  return routing(page);
}
async function routing(page: Page): Promise<FrameLocator> {
  const f = page.frameLocator("iframe");
  await expect(f.locator("#loading")).toBeHidden({ timeout: 15_000 });
  await f.locator("#tabs").getByRole("tab", { name: "Routing" }).click();
  await expect(f.locator("#routing-grid tbody tr")).toHaveCount(4);
  return f;
}
const figure = (f: FrameLocator) => f.locator("[data-hubble-sheet-zoom-reset]");
const zoomIn = (f: FrameLocator) => f.locator('[data-hubble-sheet-zoom-step="in"]');
const zoomOut = (f: FrameLocator) => f.locator('[data-hubble-sheet-zoom-step="out"]');
const zoomOf = (f: FrameLocator) => f.locator("#routing-grid").evaluate((grid) => Number(getComputedStyle(grid).zoom));
const cell = (f: FrameLocator, row: string, column: string) =>
  f.locator(`#routing-grid td[data-hubble-row="${row}"][data-hubble-column="${column}"]`);
/** The body cell under a point of the frame, pinned headings over it left out, and where in it the point is. */
const under = (f: FrameLocator, x: number, y: number) =>
  f.locator("#routing-grid").evaluate(
    (grid, [x, y]) => {
      const found = grid.ownerDocument.elementsFromPoint(x, y).find((item) => item.matches("#routing-grid tbody td"));
      if (!(found instanceof HTMLElement)) return null;
      const box = found.getBoundingClientRect();
      return { cell: `${found.dataset.hubbleRow}/${found.dataset.hubbleColumn}`, x: (x - box.left) / box.width, y: (y - box.top) / box.height };
    },
    [x, y],
  );

test("Hubble's zoom control is in the toolbar on the Routing tab only, and steps the sheet", async ({ page, request }) => {
  const f = await open(page, request);
  const slot = f.locator("[data-hubble-sheet-zoom]");
  await expect(slot).toHaveCount(1);
  await expect(slot).toHaveAttribute("id", "routing-zoom");
  await expect(slot).toHaveAttribute("role", "group");
  await expect(slot).toHaveAttribute("aria-label", "Zoom");
  await expect(f.locator("#toolbar [data-hubble-sheet-zoom]")).toBeVisible();
  await expect(slot.locator("button")).toHaveCount(3);
  await expect(zoomOut(f)).toHaveAttribute("aria-label", "Zoom out");
  await expect(zoomIn(f)).toHaveAttribute("aria-label", "Zoom in");
  await expect(figure(f)).toHaveText("100%");
  // A toolbar control high, as every control in a module page's toolbar (Hubble's decision 56; 30px before).
  expect(Math.round((await slot.boundingBox())!.height)).toBe(26);

  // At 100% and zoomed, the cells are Hubble's 12 px text in 38 px rows, drawn larger as it zooms.
  const sizes = () =>
    cell(f, "camera-2", "router").evaluate((td) => ({
      text: getComputedStyle(td).fontSize,
      row: (td.parentElement as HTMLElement).offsetHeight,
      drawn: Math.round(td.parentElement!.getBoundingClientRect().height * 10) / 10,
    }));
  expect(await sizes()).toEqual({ text: "12px", row: 38, drawn: 38 });
  await zoomIn(f).click();
  await expect(figure(f)).toHaveText("110%");
  expect(await zoomOf(f)).toBeCloseTo(1.1, 5);
  expect(await sizes()).toEqual({ text: "12px", row: 38, drawn: 41.8 });
  await zoomIn(f).click();
  await expect(figure(f)).toHaveText("125%");
  await figure(f).click();
  await expect(figure(f)).toHaveText("100%");
  expect(await zoomOf(f)).toBe(1);
  await zoomOut(f).click();
  await expect(figure(f)).toHaveText("90%");

  // Ordinary buttons: Enter and Space on them, from the keyboard.
  await zoomIn(f).focus();
  await page.keyboard.press("Enter");
  await expect(figure(f)).toHaveText("100%");
  await page.keyboard.press("Enter");
  await expect(figure(f)).toHaveText("110%");
  await figure(f).focus();
  await page.keyboard.press("Space");
  await expect(figure(f)).toHaveText("100%");

  // Tally and Setup have no sheet, and no zoom.
  await f.locator("#tabs").getByRole("tab", { name: "Tally" }).click();
  await expect(f.locator("#routing-zoom")).toBeHidden();
  await f.locator("#tabs").getByRole("tab", { name: "Setup" }).click();
  await expect(f.locator("#routing-zoom")).toBeHidden();
});

test("Control-scroll zooms about the pointer, and a pan stops at each end of the sheet", async ({ page, request }) => {
  const f = await open(page, request);
  for (let press = 0; press < 4; press++) await zoomIn(f).click();
  await expect(figure(f)).toHaveText("175%");
  const frame = (await page.locator("iframe").boundingBox())!;
  const box = (await f.locator("#routing-scroll").boundingBox())!;
  // A point low in the sheet's box, clear of its pinned headings: in the frame's own coordinates, and on the screen.
  const [x, y] = [box.x - frame.x + box.width * 0.55, box.y - frame.y + box.height - 50];
  const before = await under(f, x, y);
  expect(before).not.toBeNull();
  await page.mouse.move(frame.x + x, frame.y + y);
  await page.keyboard.down("Control");
  for (let step = 0; step < 6; step++) {
    await page.mouse.wheel(0, -40);
    await page.waitForTimeout(16);
  }
  await page.keyboard.up("Control");
  await page.waitForTimeout(400);
  expect(Number.parseInt((await figure(f).textContent())!)).toBeGreaterThan(175);
  const after = await under(f, x, y);
  expect(after?.cell).toBe(before?.cell);
  expect(Math.abs(after!.x - before!.x)).toBeLessThan(0.05);
  expect(Math.abs(after!.y - before!.y)).toBeLessThan(0.08);

  const pan = async (dx: number, dy: number) => {
    for (let step = 0; step < 30; step++) await page.mouse.wheel(dx, dy);
    await page.waitForTimeout(250);
    return f.locator("#routing-scroll").evaluate((scroller) => ({
      left: Math.round(scroller.scrollLeft),
      top: Math.round(scroller.scrollTop),
      right: scroller.scrollWidth - scroller.clientWidth,
      bottom: scroller.scrollHeight - scroller.clientHeight,
    }));
  };
  const down = await pan(0, 240);
  expect(down.bottom).toBeGreaterThan(0);
  expect(down.top).toBe(down.bottom);
  const right = await pan(240, 0);
  expect(right.right).toBeGreaterThan(0);
  expect(right.left).toBe(right.right);
  expect((await pan(0, -240)).top).toBe(0);
  expect((await pan(-240, 0)).left).toBe(0);
  // Nothing round the frame moved past the sheet's ends.
  expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);
  // Nothing runs at rest, zoomed.
  expect(await f.locator("#routing-grid").evaluate((grid) => grid.ownerDocument.getAnimations().filter((animation) => animation.playState === "running").length)).toBe(0);
});

test("the sheet opens again at the zoom it was left at, and 100% keeps nothing", async ({ page, request }) => {
  let f = await open(page, request);
  await zoomIn(f).click();
  await zoomIn(f).click();
  await expect(figure(f)).toHaveText("125%");
  // Kept 250 ms after it last changed.
  await expect.poll(() => page.evaluate(() => localStorage.getItem("routing-zoom"))).toBe('{"routing":1.25}');
  await page.reload();
  f = await routing(page);
  await expect(figure(f)).toHaveText("125%");
  expect(await zoomOf(f)).toBeCloseTo(1.25, 5);
  await figure(f).click();
  await expect(figure(f)).toHaveText("100%");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("routing-zoom"))).toBe("{}");
  await page.reload();
  f = await routing(page);
  await expect(figure(f)).toHaveText("100%");
});

test.describe("under reduced motion", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });
  test("a zoom press eases nothing", async ({ page, request }) => {
    const f = await open(page, request);
    expect(await f.locator("#routing-grid").evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
    await f.locator("#routing-grid").evaluate((grid) => {
      const eased: string[] = [];
      (window as unknown as { eased: string[] }).eased = eased;
      for (const type of ["transitionstart", "animationstart"])
        grid.ownerDocument.addEventListener(
          type,
          (event) => {
            const target = event.target as HTMLElement;
            eased.push(`${type} ${(event as TransitionEvent).propertyName ?? (event as AnimationEvent).animationName} on ${target.tagName.toLowerCase()}${target.id ? `#${target.id}` : ""}${[...target.attributes].filter((attribute) => attribute.name.startsWith("data-hubble")).map((attribute) => `[${attribute.name}]`).join("")}`);
          },
          true,
        );
    });
    await zoomIn(f).click();
    await zoomOut(f).click();
    await page.waitForTimeout(300);
    expect(
      await f.locator("#routing-grid").evaluate((grid) => [
        ...(window as unknown as { eased: string[] }).eased,
        ...grid.ownerDocument.getAnimations().filter((animation) => animation.playState === "running").map((animation) => String(animation)),
      ]),
    ).toEqual([]);
  });
});
