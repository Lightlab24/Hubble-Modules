import { test, expect, chromium, type APIRequestContext, type Browser, type Frame, type Page } from "@playwright/test";

// Owner decision 36 (Dec 13, 2026: "Yes" to "Should Hubble decide how every module page and list
// holds its scrolling?"): Hubble decides where a pan stops on every module page, and TSL writes no
// overscroll-behavior of its own. TSL Tally fills HubDash's content area (layout "full-page"), so
// Hubble holds every pan at the page's root and none ever moves what is round the frame. A box that
// scrolls holds a pan only in the ways it scrolls in now, so the device list, which scrolls only
// sideways or not at all, hands a pan up or down on to the Setup form round it.
//
// Real wheel input on the built page in tools/preview.ts, which answers Hubble's question about
// where the page sits as HubDash does: straight pans, pans both ways at once as a trackpad's often
// are, and Control-wheel, as a trackpad's pinch reaches a page. The preview's page is made to scroll
// both ways round the frame, 1500px of it on each side: HubDash puts nothing that scrolls round a
// full-page frame today, so this is the case Hubble's hold at the root guards against. Each check
// runs with hidden and with classic scrollbars.

const MARGIN = 1500;
type Delta = [number, number];
const STRAIGHT: Delta[] = [[0, 120], [0, -120], [120, 0], [-120, 0]];
/** A trackpad's pan down and to the right together, and up and to the left. */
const DIAGONAL: Delta[] = [[60, 120], [-60, -120]];

/** The browser for hidden scrollbars (the config's), or one that draws classic scrollbars. */
async function withScrollbars(classic: boolean, shared: Browser, baseURL: string | undefined, run: (page: Page) => Promise<void>) {
  const browser = classic ? await chromium.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] }) : shared;
  const context = await browser.newContext({ baseURL, viewport: { width: 1200, height: 900 }, colorScheme: "dark" });
  try {
    await run(await context.newPage());
  } finally {
    await context.close();
    if (classic) await browser.close();
  }
}

/** The page, its frame `size` in a host page that scrolls both ways round it, at its top left. */
async function open(page: Page, request: APIRequestContext, size: Delta): Promise<Frame> {
  expect((await request.post("/__reset", { data: {} })).ok()).toBe(true);
  await page.goto("/");
  const frame = (await (await page.waitForSelector("iframe")).contentFrame())!;
  await expect(frame.locator("#tabs")).toBeVisible({ timeout: 15_000 });
  await expect(frame.locator("#loading")).toBeHidden({ timeout: 15_000 });
  await page.evaluate(([width, height, margin]) => {
    for (const element of [document.documentElement, document.body]) {
      element.style.overflow = "auto";
      element.style.height = "auto";
    }
    Object.assign(document.querySelector("iframe")!.style, { width: `${width}px`, height: `${height}px`, margin: `${margin}px` });
    document.body.style.width = `${width + 2 * margin}px`;
  }, [...size, MARGIN] as const);
  await home(page);
  // Hubble's answer about where the page sits, and its reading of each box's ways at the new size.
  await page.waitForTimeout(500);
  return frame;
}

const home = (page: Page) => page.evaluate((margin) => window.scrollTo(margin, margin), MARGIN);
/** How far the host page round the frame has moved from where each pan starts it. */
const hostMoved = (page: Page) => page.evaluate((margin) => [window.scrollX - margin, window.scrollY - margin], MARGIN);

/** The middle of what shows of `selector` in the frame, in the host page's viewport. */
async function point(page: Page, frame: Frame, selector: string): Promise<Delta> {
  const box = (await page.locator("iframe").boundingBox())!;
  const [x, y] = await frame.evaluate((chosen) => {
    const r = document.querySelector(chosen)!.getBoundingClientRect();
    const left = Math.max(r.left, 0), right = Math.min(r.right, innerWidth);
    const top = Math.max(r.top, 0), bottom = Math.min(r.bottom, innerHeight);
    return [(left + right) / 2, (top + bottom) / 2];
  }, selector);
  return [box.x + x, box.y + y];
}

/**
 * Every box in the frame that scrolls put at the end of the way the pan goes, with `selector` in
 * view, then `steps` wheel steps of `delta` over it, Control held for a pinch. What is round the
 * frame can then move only if the page hands the pan on.
 */
async function pan(page: Page, frame: Frame, selector: string, delta: Delta, pinch = false) {
  await frame.evaluate(([[dx, dy], chosen]) => {
    for (const box of [document.scrollingElement, ...document.querySelectorAll("*")]) {
      if (!box || (box.scrollHeight <= box.clientHeight && box.scrollWidth <= box.clientWidth)) continue;
      if (dy > 0) box.scrollTop = box.scrollHeight;
      if (dy < 0) box.scrollTop = 0;
      if (dx > 0) box.scrollLeft = box.scrollWidth;
      if (dx < 0) box.scrollLeft = 0;
    }
    document.querySelector(chosen)!.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [delta, selector] as const);
  await home(page);
  await page.waitForTimeout(100);
  await page.mouse.move(...(await point(page, frame, selector)));
  if (pinch) await page.keyboard.down("Control");
  for (let step = 0; step < 8; step++) {
    await page.mouse.wheel(...delta);
    await page.waitForTimeout(16);
  }
  if (pinch) await page.keyboard.up("Control");
  await page.waitForTimeout(300);
}

const tab = (frame: Frame, name: string) => frame.locator("#tabs").getByRole("tab", { name, exact: true }).click();
const formTop = (frame: Frame) => frame.locator("#setup-view").evaluate((form) => form.scrollTop);

/**
 * The Setup form scrolled so the device list sits near the top of its view, a pan of six wheel
 * steps of 60px down over the list, then one up from where the list sits near the bottom: how far
 * the form moved each time, and how far it could have.
 */
async function panOverDeviceList(page: Page, frame: Frame) {
  const place = (from: "top" | "bottom") =>
    frame.evaluate((edge) => {
      const form = document.querySelector<HTMLElement>("#setup-view")!;
      const list = document.querySelector(".device-scroll")!.getBoundingClientRect();
      const view = form.getBoundingClientRect();
      form.scrollTop += edge === "top" ? list.top - view.top - 10 : list.bottom - view.bottom + 10;
      return [form.scrollTop, form.scrollHeight - form.clientHeight];
    }, from);
  const over = async (dy: number) => {
    const box = (await page.locator("iframe").boundingBox())!;
    const [x, y] = await frame.evaluate((down) => {
      const list = document.querySelector(".device-scroll")!.getBoundingClientRect();
      return [list.left + Math.min(list.width, innerWidth - list.left) / 2, down ? Math.max(list.top, 0) + 20 : Math.min(list.bottom, innerHeight) - 20];
    }, dy > 0);
    await page.mouse.move(box.x + x, box.y + y);
    for (let step = 0; step < 6; step++) {
      await page.mouse.wheel(0, dy);
      await page.waitForTimeout(30);
    }
    await page.waitForTimeout(400);
  };
  const [down, room] = await place("top");
  await over(60);
  const afterDown = await formTop(frame);
  const [up] = await place("bottom");
  await over(-60);
  const afterUp = await formTop(frame);
  return { down: afterDown - down, up: afterUp - up, room, start: [down, up] };
}

for (const classic of [false, true]) {
  const scrollbars = classic ? "classic" : "hidden";

  test(`no pan over TSL Tally moves what is round its frame (${scrollbars} scrollbars)`, async ({ browser, request, baseURL }) => {
    test.setTimeout(180_000);
    await withScrollbars(classic, browser, baseURL, async (page) => {
      const frame = await open(page, request, [600, 300]);
      for (const [view, selectors] of [
        ["Tally", ["#tabs", "#tally-view > .scroll"]],
        ["Setup", ["#tabs", "#setup-view", ".device-scroll"]],
      ] as const) {
        await tab(frame, view);
        await page.waitForTimeout(300);
        for (const selector of selectors) {
          for (const delta of [...STRAIGHT, ...DIAGONAL]) {
            await pan(page, frame, selector, delta);
            expect(await hostMoved(page), `${view} ${selector} pan ${delta.join()}`).toEqual([0, 0]);
          }
          for (const delta of [[0, 120], [0, -120]] as Delta[]) {
            await pan(page, frame, selector, delta, true);
            expect(await hostMoved(page), `${view} ${selector} pinch ${delta.join()}`).toEqual([0, 0]);
          }
        }
      }
      // Hubble holds the root because HubDash (here the preview) says the page fills the window.
      await expect(frame.locator("html")).toHaveAttribute("data-hubble-page-layout", "full-page");
      expect(await frame.locator("html").evaluate((root) => [getComputedStyle(root).overscrollBehaviorX, getComputedStyle(root).overscrollBehaviorY])).toEqual(["contain", "contain"]);
    });
  });

  test(`a pan up or down over the device list moves the Setup form when the list cannot take it (${scrollbars} scrollbars)`, async ({ browser, request, baseURL }) => {
    test.setTimeout(120_000);
    await withScrollbars(classic, browser, baseURL, async (page) => {
      // 600 wide the list is narrower than its table, so it scrolls sideways only; 900 wide it has
      // nothing to scroll with hidden scrollbars. Before the switcher is read it holds one row
      // saying so; then three.
      for (const size of [[600, 300], [900, 300]] as Delta[]) {
        const frame = await open(page, request, size);
        await tab(frame, "Setup");
        await page.waitForTimeout(300);
        for (const devices of [false, true]) {
          if (devices) {
            await frame.locator("#read").click();
            await expect(frame.locator("#device-grid tbody tr")).toHaveCount(3);
            await page.waitForTimeout(300);
          }
          const what = `${size.join("x")} ${devices ? "three devices" : "before the switcher is read"}`;
          const moved = await panOverDeviceList(page, frame);
          // The form had room both ways, and the pan moved it both ways.
          expect(moved.start[0], `${what}: room below`).toBeLessThan(moved.room - 100);
          expect(moved.start[1], `${what}: room above`).toBeGreaterThan(100);
          expect(moved.down, `${what}: the form under a pan down`).toBeGreaterThan(100);
          expect(moved.up, `${what}: the form under a pan up`).toBeLessThan(-100);
          expect(await hostMoved(page), what).toEqual([0, 0]);
          // Hubble holds the list only in the ways it scrolls: sideways at 600 wide, and at 900 none
          // with hidden scrollbars, or sideways where a classic scrollbar on the form narrows it.
          const sideways = await frame.locator(".device-scroll").evaluate((list) => list.scrollWidth > list.clientWidth);
          if (size[0] === 600 || !classic) expect(sideways, what).toBe(size[0] === 600);
          await expect(frame.locator(".device-scroll"), what).toHaveAttribute("data-hubble-scrolls", sideways ? "x" : "");
          expect(
            await frame.locator(".device-scroll").evaluate((list) => [getComputedStyle(list).overscrollBehaviorX, getComputedStyle(list).overscrollBehaviorY]),
            what,
          ).toEqual([sideways ? "contain" : "auto", "auto"]);
        }
      }
    });
  });
}
