// Checks the device lists' pan and zoom as Hubble draws them (owner decision 17), with real input,
// against a running preview started with PING_PREVIEW_FAKE=1 and
// PING_PREVIEW_DEVICES="$(node tools/zoom-check.mjs --devices)", nothing saved yet:
//   pnpm build && PING_PREVIEW_FAKE=1 PING_PREVIEW_PORT=43291 \
//     PING_PREVIEW_DEVICES="$(node tools/zoom-check.mjs --devices)" node --import tsx tools/preview.ts
//   PLAYWRIGHT=<path to @playwright/test/index.mjs> PING_PREVIEW_PORT=43291 node tools/zoom-check.mjs
// The preview's PING_RENDERER_ASSETS must be Hubble's assets with the page kit and its sheet zoom.
// It checks: Hubble's zoom control (−, the percentage, +) under each pane's list and nowhere else;
// − and + step and the percentage puts the list back to 100%; Control-scroll zooms about the pointer;
// text and rows keep Hubble's sizes at any zoom; a pan stops at each end of the list and moves
// nothing around the page; each sheet keeps its own zoom across a tab switch and a reload (HubDash's
// side of the kept zoom is played by the preview's top page here, as the preview's wrapper does not
// answer); a sheet's own window has the control in its toolbar; the offline count sits just after
// Hubble's words in the lane; a failure card stands above the timeline and the panes' bars; nothing
// runs at rest, and nothing eases under reduced motion.
import { createRequire } from "node:module";

// The first device has a 20 ms alert (the preview's), so Slowpoke is Slow; Gone never answers.
const devices = [
  "Network/Slowpoke=198.51.100.7",
  ...Array.from({ length: 24 }, (_, index) => `Network/Switch ${index + 1}=10.20.1.${index + 2}`),
  "Network/Gone=192.0.2.1",
  ...Array.from({ length: 3 }, (_, index) => `Cameras/Camera ${index + 1}=10.20.100.${101 + index}`),
].join(",");
if (process.argv[2] === "--devices") {
  console.log(devices);
  process.exit(0);
}

const { chromium } = process.env.PLAYWRIGHT ? await import(process.env.PLAYWRIGHT) : createRequire(`${process.cwd()}/`)("@playwright/test");
const base = process.env.PREVIEW_ORIGIN ?? `http://127.0.0.1:${process.env.PING_PREVIEW_PORT || 43191}`;
const browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true });
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "ok" : "FAIL"} - ${name}${detail ? ` — ${detail}` : ""}`);
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const simulate = (body) => fetch(`${base}/__simulate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const errors = [];

/**
 * A browser page with HubDash's side of the kept zoom in its top page: it answers the frame's read
 * and keeps what the frame tells it, as module-sheet-zoom.ts does. The top page can scroll, so a pan
 * that carried on past the list would move it. `window` is a sheet's own window's view.
 */
async function open({ reducedMotion = "no-preference", window: view } = {}) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 820 }, reducedMotion });
  await context.addInitScript(() => {
    if (window !== window.top) return;
    window.addEventListener("message", (event) => {
      const data = event.data;
      if (!data || data.type !== "hubble.module.spreadsheet.zoom.v1") return;
      const kept = JSON.parse(localStorage.getItem("zoom-check") || "{}");
      if (data.read === true) {
        event.ports[0]?.postMessage({ zooms: kept });
        event.ports[0]?.close();
        return;
      }
      if (typeof data.sheet !== "string" || typeof data.ratio !== "number") return;
      if (Math.abs(data.ratio - 1) < 1e-9) delete kept[data.sheet];
      else kept[data.sheet] = data.ratio;
      localStorage.setItem("zoom-check", JSON.stringify(kept));
    });
    addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = "html,body{overflow:auto!important;height:auto!important}body{display:block!important}iframe{height:820px!important;width:100%!important}body::after{content:'';display:block;height:1200px}";
      document.head.append(style);
    });
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().startsWith("Failed to load resource")) errors.push(message.text());
  });
  // A sheet's own window: Hubble's connect message names the view it shows.
  if (view)
    await page.route(`${base}/`, async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace("{type:'hubble.module.frontend.connect.v1',id:event.data.id}", `{type:'hubble.module.frontend.connect.v1',id:event.data.id,window:{view:${JSON.stringify(view)},canOpen:false}}`);
      await route.fulfill({ response, body });
    });
  return { context, page, frame: await load(page) };
}
async function load(page) {
  await page.goto(`${base}/`);
  const frame = await (await page.waitForSelector("iframe")).contentFrame();
  await frame.waitForSelector("#device-grid tbody tr.device-row", { timeout: 15_000 });
  await wait(600);
  return frame;
}
const figure = (frame, at = 0) => frame.locator("[data-hubble-sheet-zoom-reset]").nth(at).textContent();
const step = (frame, way, at = 0) => frame.locator(`[data-hubble-sheet-zoom-step="${way}"]`).nth(at).click();
const reset = (frame, at = 0) => frame.locator("[data-hubble-sheet-zoom-reset]").nth(at).click();
const zoomOf = (frame) => frame.evaluate(() => Number(getComputedStyle(document.querySelector("#device-grid")).zoom));
/** A cell's text size and its row's height, in the list's own pixels and as drawn. */
const sizes = (frame) =>
  frame.evaluate(() => {
    const cell = document.querySelector("#device-grid tbody td[data-column-id=host]");
    return { text: getComputedStyle(cell).fontSize, row: cell.parentElement.offsetHeight, drawn: Math.round(cell.parentElement.getBoundingClientRect().height * 10) / 10 };
  });
/** Where the iframe is in the top page, to put the real pointer on what is in the frame. */
const frameAt = async (page) => (await (await page.$("iframe")).boundingBox());
/** The body cell under a point of the frame (pinned headings over it left out), and where in it the point is. */
const under = (frame, x, y) =>
  frame.evaluate(
    ([x, y]) => {
      const cell = document.elementsFromPoint(x, y).find((item) => item.matches("#device-grid tbody td"));
      if (!cell) return null;
      const box = cell.getBoundingClientRect();
      return { cell: `${cell.dataset.hubbleRow}/${cell.dataset.hubbleColumn}`, x: (x - box.left) / box.width, y: (y - box.top) / box.height };
    },
    [x, y],
  );

// ----- The control, the steps and the sizes -----
{
  const { context, page, frame } = await open();
  const slots = await frame.evaluate(() =>
    [...document.querySelectorAll("[data-hubble-sheet-zoom]")].map((slot) => ({
      inBar: !!slot.closest(".pane-bar"),
      label: slot.getAttribute("aria-label"),
      buttons: [...slot.querySelectorAll("button")].map((button) => button.getAttribute("aria-label")),
      height: Math.round(slot.getBoundingClientRect().height),
    })),
  );
  check("One zoom control, under the list in its pane's bar", slots.length === 1 && slots[0].inBar, JSON.stringify(slots));
  // A toolbar control high, as every control in a module page's toolbar (Hubble's decision 56; 30px before).
  // A Hubble with Sync zoom between sheets has that button after Zoom in.
  check("It is Hubble's: Zoom out, the percentage, Zoom in, 26 px high", slots[0]?.label === "Zoom" && /^Zoom out,Zoom 100%\. Reset to 100%,Zoom in(,Sync zoom between sheets)?$/u.test(slots[0].buttons.join(",")) && slots[0].height === 26, JSON.stringify(slots[0]));
  check("The toolbar's zoom slot is left out on the whole page", await frame.locator("#own-zoom").isHidden());
  const at100 = await sizes(frame);
  check("At 100% the cells are Hubble's 12 px text in 38 px rows", at100.text === "12px" && at100.row === 38 && at100.drawn === 38, JSON.stringify(at100));
  await step(frame, "in");
  check("+ goes to 110%", (await figure(frame)) === "110%" && Math.abs((await zoomOf(frame)) - 1.1) < 1e-6);
  const at110 = await sizes(frame);
  check("Zoomed, the text and rows keep Hubble's sizes and are drawn larger", at110.text === "12px" && at110.row === 38 && Math.abs(at110.drawn - 41.8) < 0.2, JSON.stringify(at110));
  await step(frame, "in");
  check("+ again goes to 125%", (await figure(frame)) === "125%");
  await reset(frame);
  check("The percentage puts the list back to 100%", (await figure(frame)) === "100%" && (await zoomOf(frame)) === 1);
  await step(frame, "out");
  check("− goes to 90%", (await figure(frame)) === "90%");
  await reset(frame);

  // Control-scroll about the pointer, from a zoom the list already overflows at.
  for (let index = 0; index < 4; index++) await step(frame, "in");
  check("Four presses of + reach 175%", (await figure(frame)) === "175%");
  const box = await frame.evaluate(() => {
    const scroller = document.querySelector("#viewport").getBoundingClientRect();
    return { x: scroller.left, y: scroller.top, width: scroller.width, height: scroller.height };
  });
  const offset = await frameAt(page);
  const [x, y] = [box.x + box.width * 0.55, box.y + box.height - 60];
  const before = await under(frame, x, y);
  await page.mouse.move(offset.x + x, offset.y + y);
  await page.keyboard.down("Control");
  for (let index = 0; index < 6; index++) {
    await page.mouse.wheel(0, -40);
    await wait(16);
  }
  await page.keyboard.up("Control");
  await wait(400);
  const after = await under(frame, x, y);
  const zoomed = await figure(frame);
  check(
    "Control-scroll zooms in about the pointer: the same cell, at the same place in it",
    Number.parseInt(zoomed) > 175 && before?.cell === after?.cell && Math.abs(before.x - after.x) < 0.05 && Math.abs(before.y - after.y) < 0.08,
    `${zoomed}, ${JSON.stringify(before)} → ${JSON.stringify(after)}`,
  );

  // A pan stops at each end, and the page round the frame stays where it is.
  const pan = async (dx, dy) => {
    for (let index = 0; index < 30; index++) await page.mouse.wheel(dx, dy);
    await wait(250);
    return frame.evaluate(() => {
      const scroller = document.querySelector("#viewport");
      return { left: Math.round(scroller.scrollLeft), top: Math.round(scroller.scrollTop), right: scroller.scrollWidth - scroller.clientWidth, bottom: scroller.scrollHeight - scroller.clientHeight };
    });
  };
  const down = await pan(0, 240);
  const right = await pan(240, 0);
  const up = await pan(0, -240);
  const left = await pan(-240, 0);
  const outside = await page.evaluate(() => [scrollX, scrollY]);
  check(
    "A pan stops at the bottom, the right, the top and the left of the list",
    down.top === down.bottom && right.left === right.right && up.top === 0 && left.left === 0 && down.bottom > 0 && right.right > 0,
    JSON.stringify({ down, right, up, left }),
  );
  check("Nothing round the frame moved past the list's ends", outside[0] === 0 && outside[1] === 0, JSON.stringify(outside));
  const running = await frame.evaluate(() => document.getAnimations().filter((animation) => animation.playState === "running").length);
  check("Nothing runs at rest, zoomed", running === 0, String(running));

  // Each sheet keeps its own zoom: the Cameras tab opens at its own, and Network comes back at its.
  const kept = await figure(frame);
  await frame.locator("#sheet-tabs [role=tab]", { hasText: "Cameras" }).click();
  await wait(500);
  check("A tab switched to opens at its own zoom (100% here), with the control still under the list", (await figure(frame)) === "100%" && (await zoomOf(frame)) === 1);
  await step(frame, "in");
  await wait(400);
  await frame.locator("#sheet-tabs [role=tab]", { hasText: "Network" }).click();
  await wait(500);
  check("Back on Network the list is at the zoom it was left at", (await figure(frame)) === kept, `${await figure(frame)} (left at ${kept})`);
  await wait(400);
  const reloaded = await load(page);
  await wait(300);
  check("After a reload the sheet opens at its kept zoom", (await figure(reloaded)) === kept && Math.abs((await zoomOf(reloaded)) * 100 - Number.parseInt(kept)) < 1, `${await figure(reloaded)} (left at ${kept})`);
  await frame.page().evaluate(() => localStorage.getItem("zoom-check")).then((stored) => check("HubDash keeps one zoom for each sheet, by its ID", /"sheet-1":/u.test(stored) && /"sheet-2":1\.1/u.test(stored), stored));
  await reset(reloaded);
  await wait(400);
  await reloaded.locator("#sheet-tabs [role=tab]", { hasText: "Cameras" }).click();
  await wait(300);
  await reset(reloaded);
  await wait(400);
  check("100% keeps nothing", (await page.evaluate(() => localStorage.getItem("zoom-check"))) === "{}");
  await reloaded.locator("#sheet-tabs [role=tab]", { hasText: "Network" }).click();
  await wait(300);

  // The offline count just after Hubble's words in the lane, at Hubble's gap, at any zoom and sideways scroll.
  await reloaded.waitForFunction(() => !document.querySelector("#device-grid .lane-head .lane-offline")?.hidden, null, { timeout: 15_000 });
  await reloaded.waitForFunction(() => /slow/u.test(document.querySelector("#device-grid .lane-head .lane-slot")?.textContent ?? ""), null, { timeout: 15_000 });
  const place = () =>
    reloaded.evaluate(() =>
      ["head", "foot"].map((where) => {
        const line = document.querySelector(`#device-grid .lane-${where} .lane-line`);
        const slot = line.firstElementChild;
        const note = line.querySelector(".lane-offline");
        let end = 0;
        const walker = document.createTreeWalker(slot, NodeFilter.SHOW_TEXT);
        for (let text = walker.nextNode(); text; text = walker.nextNode()) {
          if (!text.textContent.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(text);
          end = Math.max(end, range.getBoundingClientRect().right);
        }
        const scale = line.getBoundingClientRect().width / line.offsetWidth;
        const gap = Number.parseFloat(getComputedStyle(slot.firstElementChild).columnGap);
        return { where, words: slot.textContent.trim(), gap: Math.round(((note.getBoundingClientRect().left - end) / scale) * 10) / 10, want: gap, centre: Math.round(note.getBoundingClientRect().top + note.getBoundingClientRect().height / 2 - (line.getBoundingClientRect().top + line.getBoundingClientRect().height / 2)) };
      }),
    );
  const near = (spots) => spots.every((spot) => Math.abs(spot.gap - spot.want) <= 1 && Math.abs(spot.centre) <= 1);
  const at1 = await place();
  check("The offline count sits just after Hubble's words, at Hubble's gap, in the lane's name and strip", near(at1), JSON.stringify(at1));
  await reloaded.locator('[data-hubble-sheet-zoom-step="in"]').first().click();
  await reloaded.locator('[data-hubble-sheet-zoom-step="in"]').first().click();
  await reloaded.evaluate(() => (document.querySelector("#viewport").scrollLeft = 400));
  await wait(400);
  const atZoom = await place();
  check("Zoomed and scrolled sideways, it still follows Hubble's words", near(atZoom), JSON.stringify(atZoom));
  await reset(reloaded);
  await wait(300);

  // A failure card stands above the timeline and the panes' bars.
  await simulate({ failNextSave: true });
  await reloaded.locator('#device-grid td[data-device-id="seed-2"][data-column-id="name"]').click();
  await page.keyboard.type("Edge 2");
  await page.keyboard.press("Enter");
  await reloaded.locator("[data-hubble-toast]").first().waitFor({ timeout: 5_000 });
  await wait(400);
  const card = await reloaded.evaluate(() => {
    const box = (selector) => document.querySelector(selector).getBoundingClientRect();
    const toast = box("[data-hubble-toast]");
    return { bottom: toast.bottom, timeline: box("#timeline").top, bar: box(".pane-bar").top, chart: box("#chart").top };
  });
  check("The failure card stands clear of the timeline's bars and the pane's bar", card.bottom <= card.bar && card.bottom < card.chart, JSON.stringify(card));
  await reloaded.locator("[data-hubble-toast] button[aria-label]").last().click().catch(() => undefined);
  await context.close();
}

// ----- A sheet's own window: the control in its toolbar -----
{
  const { context, frame } = await open({ window: "sheet-2" });
  const own = await frame.evaluate(() => [...document.querySelectorAll("[data-hubble-sheet-zoom]")].map((slot) => ({ id: slot.id, toolbar: !!slot.closest("[data-hubble-strip=toolbar]") })));
  check("A sheet's own window has one zoom control, in its toolbar", own.length === 1 && own[0].id === "own-zoom" && own[0].toolbar, JSON.stringify(own));
  await step(frame, "in");
  check("It zooms the window's one list", (await figure(frame)) === "110%" && Math.abs((await zoomOf(frame)) - 1.1) < 1e-6);
  await reset(frame);
  await context.close();
}

// ----- Reduced motion: nothing eases -----
{
  const { context, frame } = await open({ reducedMotion: "reduce" });
  await frame.evaluate(() => {
    window.__eased = [];
    for (const type of ["transitionstart", "animationstart"]) addEventListener(type, (event) => window.__eased.push(`${type} ${event.propertyName ?? event.animationName}`), true);
  });
  await step(frame, "in");
  await step(frame, "out");
  await wait(300);
  const eased = await frame.evaluate(() => [...window.__eased, ...document.getAnimations().filter((animation) => animation.playState === "running").map((animation) => animation.animationName ?? animation.transitionProperty)]);
  check("Under reduced motion a zoom press eases nothing and nothing runs", eased.length === 0, JSON.stringify(eased));
  await context.close();
}

check("No errors in the page", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
