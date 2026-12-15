// Checks the timeline's grip and its size in windows of every height, with real input, against a
// running preview with fake pings:
//   pnpm build && PING_PREVIEW_FAKE=1 PING_PREVIEW_DEVICES="A=10.0.0.1,B=10.0.0.2,C=10.0.0.3,D=10.0.0.4,E=10.0.0.5,F=10.0.0.6,G=10.0.0.7,Off=192.0.2.1" npx tsx tools/preview.ts
//   PLAYWRIGHT=<path to @playwright/test/index.mjs> CHROME=<Chrome for Testing> node tools/graph-check.mjs
// Dragging the grip resizes the timeline under the pointer and is kept once, when it ends; dragging it
// down to its line, a click on it, Enter or the chevron hide and show the graph; the arrow keys, Home
// and End step it. A small graph drops its row of controls and offers Back to now over its bars. A
// shorter window keeps the list's header and two rows on show and folds the graph when even its
// smallest won't fit, and a taller one brings back the size dragged to. Nothing above the list moves,
// the page never scrolls out of its window, and a reload opens at the size it was left at.
// SHOTS=<folder> keeps a picture of each state.
const { chromium } = await import(process.env.PLAYWRIGHT ?? "@playwright/test");
const origin = process.env.PREVIEW_ORIGIN ?? "http://127.0.0.1:43191";
const shots = process.env.SHOTS;
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "ok" : "FAIL"} - ${name}${detail ? ` (${detail})` : ""}`);
};
const place = async () => (await (await fetch(`${origin}/__inspect`)).json()).place ?? {};
const writes = async () => (await (await fetch(`${origin}/__inspect`)).json()).writes;
await fetch(`${origin}/__simulate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reset: true }) });

const browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(origin);
  const frame = page.frameLocator("iframe");
  await frame.locator("#device-grid tbody tr.device-row").nth(3).waitFor({ timeout: 15_000 });
  await page.waitForTimeout(700);
  let inner = page.frames().find((item) => item !== page.mainFrame());
  const shot = async (name) => shots && (await page.screenshot({ path: `${shots}/graph-${name}.png` }));
  const box = (selector) => inner.evaluate((s) => { const b = document.querySelector(s).getBoundingClientRect(); return { top: Math.round(b.top), height: Math.round(b.height), bottom: Math.round(b.bottom) }; }, selector);
  const state = () => inner.evaluate(() => {
    const timeline = document.getElementById("timeline");
    const grid = document.getElementById("device-grid");
    const work = document.querySelector(".work-area").getBoundingClientRect();
    const rows = [...grid.tBodies[0].querySelectorAll("tr.device-row")].filter((row) => row.getBoundingClientRect().bottom <= work.bottom + 0.5).length;
    return {
      folded: timeline.dataset.folded === "true",
      controls: timeline.dataset.controls === "true",
      squeezed: timeline.dataset.squeezed === "true",
      height: Math.round(timeline.getBoundingClientRect().height),
      chart: Math.round(document.getElementById("chart").getBoundingClientRect().height),
      legendShown: getComputedStyle(document.querySelector(".legend")).visibility === "visible",
      rows,
      headerTop: Math.round(document.querySelector(".app-header").getBoundingClientRect().top),
      scrolled: document.scrollingElement.scrollTop + document.getElementById("app").scrollTop,
      now: !document.getElementById("tl-now").hidden,
      toggle: document.getElementById("graph-toggle").getAttribute("aria-label"),
    };
  });
  const above = () => inner.evaluate(() => JSON.stringify([".app-header", ".toolbar", ".toolbar.alerts", "#device-grid thead"].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().top))));

  // The size it always had.
  let now = await state();
  check("opens at the size it always had, with its row of controls", now.chart === 190 && now.controls && now.legendShown && !now.folded, JSON.stringify(now));
  await shot("1-default");
  const fixed = await above();

  // Drag the grip down: the timeline follows the pointer, and is kept only when the drag ends.
  const grip = await frame.locator("#tl-grip").boundingBox();
  const x = grip.x + grip.width / 2;
  const y0 = grip.y + grip.height / 2;
  const before = await writes();
  await page.mouse.move(x, y0);
  await page.mouse.down();
  let followed = true;
  for (let step = 1; step <= 8; step++) {
    await page.mouse.move(x, y0 + step * 12);
    const g = await frame.locator("#tl-grip").boundingBox();
    if (Math.abs(g.y + g.height / 2 - (y0 + step * 12)) > 1) followed = false;
  }
  check("the grip stays under the pointer as it is dragged", followed);
  check("nothing is kept while the drag goes on", (await place()).graphHeight === undefined);
  await page.mouse.up();
  await page.waitForTimeout(150);
  now = await state();
  check("the drag is kept once it ends, for this window only, and never saved with the list", (await place()).graphHeight === now.height && (await writes()) === before, JSON.stringify(await place()));
  check("nothing above the list moved", (await above()) === fixed);

  // Way smaller: the bars stay, their row of controls goes.
  await page.mouse.move(x, y0 + 96);
  await page.mouse.down();
  // 80 px more leaves it between its smallest and its line, where it stays at its smallest.
  for (let step = 1; step <= 4; step++) await page.mouse.move(x, y0 + 96 + step * 20);
  await page.mouse.up();
  await page.waitForTimeout(150);
  now = await state();
  check("dragged way down it keeps small bars without their row of controls", !now.folded && now.chart === 56 && !now.legendShown, JSON.stringify(now));
  const small = now.height;
  await shot("2-small");
  // Two fingers back through time: Back to now shows over the bars and takes it back.
  const chart = await frame.locator("#chart").boundingBox();
  await page.mouse.move(chart.x + chart.width * 0.6, chart.y + chart.height * 0.5);
  for (let step = 0; step < 6; step++) await page.mouse.wheel(-120, 0);
  await page.waitForTimeout(300);
  now = await state();
  const nowButton = await frame.locator("#tl-now").boundingBox();
  check("a small graph offers Back to now over its bars", now.now && nowButton.y >= chart.y && nowButton.y + nowButton.height <= chart.y + chart.height, JSON.stringify(nowButton));
  await shot("3-back-to-now");
  await frame.locator("#tl-now").click();
  await page.waitForTimeout(200);
  check("Back to now follows the present again", !(await state()).now);

  // Dragged down to its line, the graph hides and keeps the size it was dragged to.
  const g2 = await frame.locator("#tl-grip").boundingBox();
  await page.mouse.move(x, g2.y + g2.height / 2);
  await page.mouse.down();
  for (let step = 1; step <= 6; step++) await page.mouse.move(x, g2.y + g2.height / 2 + step * 15);
  await page.mouse.up();
  await page.waitForTimeout(150);
  now = await state();
  let kept = await place();
  check("dragged down to its line the graph hides, keeping its size", now.folded && !now.squeezed && kept.graphHidden === true && kept.graphHeight === small, JSON.stringify(kept));
  check("a hidden graph leaves the list its room", now.rows === 8 && now.toggle === "Show the graph", JSON.stringify(now));
  await shot("4-hidden");

  // Click the grip: it shows at its size, and the click is drawn at once.
  const shownIn = await inner.evaluate(() => new Promise((resolve) => {
    const body = document.getElementById("tl-body");
    const start = performance.now();
    document.getElementById("tl-grip").click();
    requestAnimationFrame(() => resolve({ ms: performance.now() - start, height: body.getBoundingClientRect().height }));
  }));
  now = await state();
  check("a click on the grip shows the graph at its size, in the next frame", !now.folded && now.height === small && shownIn.height > 0 && shownIn.ms < 50, JSON.stringify(shownIn));
  await frame.locator("#graph-toggle").click();
  // The graph hides in the next frame; this window's place reaches the worker a moment later.
  const hiddenNow = (await state()).folded;
  let hiddenKept = false;
  for (let tries = 0; tries < 20 && !hiddenKept; tries++) hiddenKept = (await place()).graphHidden === true || (await page.waitForTimeout(50), false);
  check("the chevron hides it", hiddenNow && hiddenKept, JSON.stringify({ folded: hiddenNow, kept: hiddenKept }));
  await frame.locator("#tl-grip").focus();
  await page.keyboard.press("Enter");
  check("Enter on the grip shows it", !(await state()).folded);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  check("the arrow keys step it 24 px", (await state()).height === small + 48);
  await page.keyboard.press("End");
  now = await state();
  const listRoom = await box(".work-area");
  // The header is the lane's name over the column names, with a little room above; a row is Hubble's
  // sheet row (38 px at every text size), read from the page rather than copied.
  const row = (await box("#device-grid tbody tr.device-row")).height;
  const least = (await box("#device-grid thead")).bottom - listRoom.top + 2 * row;
  check("End makes it the tallest that leaves the list its header and two rows", now.rows === 2 && listRoom.height >= least && listRoom.height < least + row, `${listRoom.height} px, ${now.rows} rows of ${row} px, header and two rows ${least} px`);
  await page.keyboard.press("Home");
  check("Home makes it the smallest", (await state()).chart === 56);
  await page.keyboard.press("ArrowDown");
  check("Down from the smallest hides it, as a drag does", (await state()).folded);
  await page.keyboard.press("ArrowUp");
  // Back to a middle size for the window checks.
  for (let step = 0; step < 4; step++) await page.keyboard.press("ArrowUp");
  await page.waitForTimeout(150);
  const middle = (await state()).height;
  check("Up opens it again", middle === small + 96, String(middle));

  // Shorter windows: the list keeps two rows, the graph gives way, then folds; taller brings it back.
  const heights = [];
  // 440 keeps the graph near its smallest beside two of Hubble's 38 px rows; at 420 it folds.
  for (const height of [800, 600, 500, 440, 420, 360, 300]) {
    await page.setViewportSize({ width: 1400, height });
    await page.waitForTimeout(250);
    now = await state();
    heights.push(`${height}:${now.folded ? (now.squeezed ? "folded" : "hidden") : now.height}/${now.rows}rows`);
    if (!now.folded) check(`${height} px tall: the list keeps at least two rows beside the graph`, now.rows >= 2, JSON.stringify(now));
    check(`${height} px tall: nothing scrolls out of the window`, now.headerTop === 0 && now.scrolled === 0);
    if (height === 420) await shot("5-420");
  }
  console.log(`  heights: ${heights.join(" ")}`);
  check("the shortest window folds the graph for itself, not as if it were hidden", now.folded && now.squeezed && !(await place()).graphHidden);
  await shot("6-300");
  // In a short window, walking down the list never scrolls the page out of the window.
  await frame.locator("#device-grid tbody tr.device-row").first().locator("td").nth(1).click();
  for (let step = 0; step < 10; step++) await page.keyboard.press("ArrowDown");
  now = await state();
  check("walking down the list in a short window keeps the page in its window", now.headerTop === 0 && now.scrolled === 0, JSON.stringify(now));
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.waitForTimeout(250);
  check("a taller window brings back the size dragged to", (await state()).height === middle);
  check("nothing above the list moved", (await above()) === fixed);

  // A reload opens at the size the window was left at.
  await page.reload();
  await frame.locator("#device-grid tbody tr.device-row").nth(3).waitFor();
  await page.waitForTimeout(500);
  inner = page.frames().find((item) => item !== page.mainFrame());
  check("a reload opens at the size it was left at", (await state()).height === middle);
  check("no page errors", errors.length === 0, errors.join("; "));
  await page.close();
} finally {
  await browser.close();
}
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
