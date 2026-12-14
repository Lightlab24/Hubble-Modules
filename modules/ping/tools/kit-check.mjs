// Checks the device list as one of Hubble's sheets (module-page-kit-v1), with real input, against a
// running preview with no saved text size and these devices (the first has a 20 ms alert, so it is Slow):
//   pnpm build && PING_PREVIEW_FAKE=1 PING_PREVIEW_PORT=43291 \
//     PING_PREVIEW_DEVICES="Slowpoke=198.51.100.7,Core switch=10.0.0.1,Router=10.0.0.2,Gone=192.0.2.1" npx tsx tools/preview.ts
//   PLAYWRIGHT=<path to @playwright/test/index.mjs> PREVIEW_ORIGIN=http://127.0.0.1:43291 node tools/kit-check.mjs
// The preview's PING_RENDERER_ASSETS must be Hubble's assets with the page kit. It checks: the text
// size tool redraws the list in the frame of the press, rows 38 px at every size; Edit cell; a
// refused value sent again by Enter, Enter; a device that does not answer in Ping's No answer
// purple (Status cell, header, the lane's name and strip), measured for contrast on what it sits
// on, and amber only for slow; no grid lines; the focus ring; nothing easing between a press and
// what it sets; the healthy header dot still with motion on; and every animation the page has
// stopping under reduced motion.
const { chromium } = await import(process.env.PLAYWRIGHT ?? "@playwright/test");
const origin = process.env.PREVIEW_ORIGIN ?? "http://127.0.0.1:43291";
const shots = process.env.SHOTS;
const browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true });
let failed = 0;
let gaps = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "ok" : "FAIL"} - ${name}${detail ? ` — ${detail}` : ""}`);
};
/** A check of a piece Hubble draws and Ping only mounts: reported, not counted against the page. */
const hubbles = (name, ok, detail = "") => {
  if (!ok) gaps++;
  console.log(`${ok ? "ok" : "GAP"} - ${name}${ok ? "" : " (Hubble's piece, not the page's)"}${detail ? ` — ${detail}` : ""}`);
};
const saved = async () => (await (await fetch(`${origin}/__inspect`)).json()).document;
const simulate = (body) => fetch(`${origin}/__simulate`, { method: "POST", body: JSON.stringify(body) });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** WCAG contrast of two [r, g, b]. */
function contrast(a, b) {
  const light = (rgb) => {
    const [r, g, bl] = rgb.map((value) => {
      const c = value / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100;
}
const rgbOf = (text) => text.match(/[\d.]+/g).slice(0, 3).map(Number);
const near = (a, b, by = 3) => a.every((value, index) => Math.abs(value - b[index]) <= by);

async function open(reducedMotion) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 820 }, reducedMotion });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().startsWith("Failed to load resource")) errors.push(message.text());
  });
  await page.goto(origin);
  let frame;
  for (let tries = 0; tries < 200 && !frame; tries++) {
    frame = page.frames().find((item) => item.url().includes("/ui/index.html"));
    if (!frame) await wait(50);
  }
  await frame.waitForSelector("#device-grid tbody tr", { timeout: 15_000 });
  // Long enough for Gone to miss its 3 s and go Offline.
  await frame.waitForFunction(() => document.querySelector("#device-grid [data-own=offline]")?.textContent === "Offline", null, { timeout: 15_000 });
  // A sheet is hidden while it opens, and takes no press, until HubDash says which zoom it opens at, or for 400 ms with no
  // answer, as in this preview (the SDK's opening mark). Gone can read Offline sooner, and a press in that time missed
  // the check circle: the reduced-motion page's first press, so its header counted Gone ("2 of 3 online · 1 offline").
  await frame.waitForFunction(() => !document.querySelector("[data-hubble-sheet-opening]"), null, { timeout: 15_000 });
  return { context, page, frame, errors };
}
/** The colour of single screen pixels, page coordinates, from a picture of the whole page. */
async function pixels(page, points) {
  const picture = await page.screenshot({ type: "png" });
  return page.evaluate(
    async ({ data, points }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0);
      return points.map(([x, y]) => [...context.getImageData(Math.round(x), Math.round(y), 1, 1).data.slice(0, 3)]);
    },
    { data: picture.toString("base64"), points },
  );
}
const cell = (frame, row, column) => frame.locator(`#device-grid td[data-hubble-row="${row}"][data-hubble-column="${column}"]`);
/** Presses at the middle of an element with the pointer already resting there (its arrival may ease; the press may not). */
async function press(page, locator, button = "left") {
  const box = await locator.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await wait(300);
  await page.mouse.down({ button });
  await page.mouse.up({ button });
}
/**
 * Presses an element and reads `read` (an expression, in the frame) in the first frame after the
 * press and again once everything has settled, with every finite animation or transition running
 * in that first frame.
 */
async function firstFrame(page, frame, locator, read) {
  await frame.evaluate((read) => {
    window.__first = undefined;
    window.addEventListener(
      "click",
      () =>
        requestAnimationFrame(() => {
          const running = document
            .getAnimations()
            // A toast's line running out (from an earlier refusal) is no press's feedback.
            .filter((animation) => animation.playState === "running" && animation.effect?.getTiming().iterations !== Infinity && !animation.effect?.target?.closest?.("[data-hubble-toast]"))
            .map((animation) => `${animation.animationName ?? animation.transitionProperty} on ${animation.effect?.target?.tagName}`);
          window.__first = { value: (0, eval)(read), running };
        }),
      { capture: true, once: true },
    );
  }, read);
  await press(page, locator);
  await frame.waitForFunction(() => window.__first !== undefined);
  const first = await frame.evaluate(() => window.__first);
  await wait(600);
  return { first: first.value, running: first.running, settled: await frame.evaluate((read) => (0, eval)(read), read) };
}
/** Opens a row's menu with a right press and lists every animation or transition that started meanwhile, with its time. */
async function menuOpens(page, frame) {
  await frame.evaluate(() => {
    window.__moves = [];
    const note = (event) => {
      const style = getComputedStyle(event.target);
      window.__moves.push(`${event.animationName ?? event.propertyName} ${event.animationName ? style.animationDuration : style.transitionDuration} ${event.target.getAttribute("role") ?? event.target.tagName}`);
    };
    document.addEventListener("animationstart", note, true);
    document.addEventListener("transitionstart", note, true);
  });
  await press(page, cell(frame, "seed-2", "name"), "right");
  await frame.getByRole("menuitem").first().waitFor();
  await wait(300);
  const moves = await frame.evaluate(() => window.__moves);
  await page.keyboard.press("Escape");
  return moves;
}
const own = (frame, selector) =>
  frame.evaluate((selector) => {
    const element = document.querySelector(selector);
    if (!element || element.hidden) return null;
    const style = getComputedStyle(element);
    const dot = getComputedStyle(element, "::before");
    return { text: element.textContent, color: style.color, dot: dot.content === "none" ? null : dot.backgroundColor, reason: element.getAttribute("data-hubble-own") ?? element.closest("[data-hubble-own]")?.getAttribute("data-hubble-own") ?? null };
  }, selector);

try {
  await simulate({ reset: true });
  const { context, page, frame, errors } = await open("no-preference");
  const purple = [169, 124, 240];

  // The sheet: Hubble's, with its marks, no grid frame or lines of Ping's own.
  const marks = await frame.evaluate(() => {
    const table = document.getElementById("device-grid");
    const cells = [...table.querySelectorAll("td, th")];
    const lines = cells.filter((item) => ["Top", "Right", "Bottom", "Left"].some((side) => {
      const style = getComputedStyle(item);
      return Number.parseFloat(style[`border${side}Width`]) > 0 && style[`border${side}Style`] !== "none" && !style[`border${side}Color`].endsWith(", 0)");
    }));
    return { sheet: table.hasAttribute("data-hubble-sheet"), scroll: table.parentElement.hasAttribute("data-hubble-sheet-scroll"), rowNumbers: table.querySelectorAll("[data-hubble-row-number]").length, rows: table.tBodies[0].rows.length, lined: lines.length, classes: [...document.querySelectorAll("[class*=hubble-]")].filter((item) => item.closest("#device-grid") && !item.closest(".lane-slot") && !item.closest("[data-hubble-sheet] [data-hubble-cell-control]")).length };
  });
  check("The list is one of Hubble's sheets, with its row numbers", marks.sheet && marks.scroll && marks.rowNumbers === marks.rows, JSON.stringify(marks));
  check("No cell of the list draws a line", marks.lined === 0, `${marks.lined} cells with a border`);
  {
    const ip = await cell(frame, "seed-3", "host").boundingBox();
    const over = await cell(frame, "seed-3", "average").boundingBox();
    const below = await cell(frame, "seed-4", "average").boundingBox();
    const [left, seam, right, above, rowSeam, under] = await pixels(page, [
      [ip.x + ip.width - 3, ip.y + ip.height - 4], [ip.x + ip.width, ip.y + ip.height - 4], [ip.x + ip.width + 3, ip.y + ip.height - 4],
      [over.x + over.width - 8, over.y + over.height - 3], [over.x + over.width - 8, below.y], [over.x + over.width - 8, below.y + 3],
    ]);
    check("Between two cells and two rows the sheet is bare: no grid line", near(seam, left) && near(seam, right) && near(rowSeam, above) && near(rowSeam, under), JSON.stringify({ left, seam, right, above, rowSeam, under }));
  }

  // Text size: Hubble's tool draws the list at the size in the frame of the press, rows 38 px.
  const readSize = `(() => { const t = document.getElementById("device-grid"); const td = t.querySelector("td[data-column-id=name]"); return { text: getComputedStyle(td).fontSize, heading: getComputedStyle(t.querySelector("th[data-column-id=host]")).fontSize, rows: [...t.tBodies[0].rows].map((row) => Math.round(row.getBoundingClientRect().height)), value: document.querySelector("[aria-label='Workbook text size value']")?.textContent }; })()`;
  const startSize = Number(await frame.getByLabel("Workbook text size value").textContent());
  const metrics = await frame.evaluate(() => getComputedStyle(document.getElementById("device-grid")).getPropertyValue("--hubble-sheet-text-size"));
  check("A list with no size of its own is at Hubble's", startSize === 12 && (await saved()).view.textSize === undefined, `${startSize}, ${metrics}`);
  const bigger = await firstFrame(page, frame, frame.getByRole("button", { name: "Increase text size" }), readSize);
  check(
    "+ draws the list one size bigger in the frame of the press, rows 38 px, nothing easing",
    JSON.stringify(bigger.first) === JSON.stringify(bigger.settled) && bigger.first.text === `${startSize + 1}px` && bigger.first.value === String(startSize + 1) && bigger.first.rows.every((height) => height === 38) && bigger.running.length === 0,
    JSON.stringify(bigger),
  );
  check("and saves it as the lists' own", (await saved()).view.textSize === startSize + 1);
  const minus = frame.getByRole("button", { name: "Decrease text size" });
  for (let size = startSize + 1; size > 9; size--) await press(page, minus);
  const smallest = await frame.evaluate((read) => (0, eval)(read), readSize);
  const plus = frame.getByRole("button", { name: "Increase text size" });
  for (let size = 9; size < 24; size++) await press(page, plus);
  const largest = await frame.evaluate((read) => (0, eval)(read), readSize);
  check("At 9 and 24 px the rows are 38 px, the headings a pixel under the cells", smallest.text === "9px" && largest.text === "24px" && smallest.heading === "8px" && largest.heading === "23px" && [...smallest.rows, ...largest.rows].every((height) => height === 38), JSON.stringify({ smallest, largest }));
  for (let size = 24; size > 13; size--) await press(page, minus);
  await wait(500);
  const back = await frame.evaluate((read) => (0, eval)(read), readSize);
  check("Back to 13, saved", (await saved()).view.textSize === 13 && back.text === "13px", `${(await saved()).view.textSize} ${JSON.stringify(back)}`);

  // Edit cell, from the row's menu: Hubble's editor opens with the keyboard in it.
  await press(page, cell(frame, "seed-3", "host"), "right");
  await frame.getByRole("menuitem", { name: "Edit cell" }).click();
  const editing = await frame.evaluate(() => ({ tag: document.activeElement?.tagName, value: document.activeElement?.value }));
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("10.0.0.22");
  await page.keyboard.press("Enter");
  await wait(400);
  check("Edit cell opens Hubble's editor on the cell with the keyboard in it, and Enter saves", editing.tag === "INPUT" && editing.value === "10.0.0.2" && (await saved()).devices.find((row) => row.id === "seed-3").values.host === "10.0.0.22", JSON.stringify(editing));

  // A value the list refused is sent again by Enter, Enter.
  await simulate({ failNextSave: true });
  await cell(frame, "seed-2", "name").dblclick();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Core 2");
  await page.keyboard.press("Enter");
  await frame.waitForFunction(() => document.querySelector('#device-grid td[data-hubble-row="seed-2"][data-hubble-column="name"]')?.getAttribute("data-hubble-cell-invalid") === "true", null, { timeout: 5000 }).catch(() => undefined);
  const refused = await frame.evaluate(() => {
    const td = document.querySelector('#device-grid td[data-hubble-row="seed-2"][data-hubble-column="name"]');
    return { text: td.textContent, invalid: td.getAttribute("data-hubble-cell-invalid") };
  });
  const afterRefusal = (await saved()).devices.find((row) => row.id === "seed-2").values.name;
  await press(page, cell(frame, "seed-2", "name"));
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await wait(600);
  const resent = (await saved()).devices.find((row) => row.id === "seed-2").values.name;
  const cleared = await frame.evaluate(() => document.querySelector('#device-grid td[data-hubble-row="seed-2"][data-hubble-column="name"]').getAttribute("data-hubble-cell-invalid"));
  check("A refused value stays in its cell, marked, and Enter, Enter sends it again", refused.text === "Core 2" && refused.invalid === "true" && afterRefusal === "Core switch" && resent === "Core 2" && cleared !== "true", JSON.stringify({ refused, afterRefusal, resent, cleared }));

  // No answer: Ping's purple, with the words that say what is wrong; amber stays slow.
  const status = await own(frame, '#device-grid td[data-hubble-row="seed-4"][data-hubble-column="status"] [data-own=offline]');
  const header = await own(frame, "#fleet-status");
  const head = await own(frame, ".lane-head .lane-offline");
  const foot = await own(frame, ".lane-foot .lane-offline");
  const slowCell = await frame.evaluate(() => document.querySelector('#device-grid td[data-hubble-row="seed-1"][data-hubble-column="status"]').getAttribute("data-hubble-cell-status"));
  const lane = await frame.evaluate(() => ({ head: document.querySelector(".lane-head .lane-slot").innerText.replace(/\s+/g, " ").trim(), foot: document.querySelector(".lane-foot .lane-slot").innerText.replace(/\s+/g, " ").trim(), root: document.documentElement.style.getPropertyValue("--ping-lost"), plain: document.documentElement.dataset.lostWords ?? null }));
  check("Gone's Status is Offline, its dot and word in Ping's No answer purple, declared", status?.text === "Offline" && near(rgbOf(status.color), purple, 0) && near(rgbOf(status.dot), purple, 0) && !!status.reason, JSON.stringify(status));
  check("The header says what is wrong, in the purple while a device does not answer", header?.text === "3 of 4 online · 1 offline · 1 slow" && near(rgbOf(header.color), purple, 0) && near(rgbOf(header.dot), purple, 0) && !!header.reason, JSON.stringify(header));
  check("The lane's name and strip count it in the purple; Hubble's amber says only what is slow", head?.text === "1 offline" && foot?.text === "1 offline" && near(rgbOf(head.color), purple, 0) && near(rgbOf(foot.color), purple, 0) && lane.head === "Devices 1 slow" && /1 slow$/u.test(lane.foot) && slowCell === "attention", JSON.stringify({ head, foot, lane, slowCell }));
  check("The purple is the Colors editor's No answer colour, readable as it is", lane.root.toLowerCase() === "#a97cf0" && lane.plain === null, JSON.stringify(lane));
  {
    // Contrast, from the screen: each purple word against the pixels beside it.
    const statusBox = await cell(frame, "seed-4", "status").boundingBox();
    const headerBox = await frame.locator("#fleet-status").boundingBox();
    const footBox = await frame.locator(".lane-foot .lane-offline").boundingBox();
    const [laneGround, headerGround, footGround] = await pixels(page, [[statusBox.x + statusBox.width - 4, statusBox.y + statusBox.height / 2], [headerBox.x - 14, headerBox.y + headerBox.height / 2], [footBox.x - 6, footBox.y + footBox.height / 2]]);
    await press(page, cell(frame, "seed-4", "name"));
    await wait(200);
    const [selectedGround] = await pixels(page, [[statusBox.x + statusBox.width - 4, statusBox.y + statusBox.height / 2]]);
    const ratios = { lane: contrast(purple, laneGround), selectedRow: contrast(purple, selectedGround), header: contrast(purple, headerGround), strip: contrast(purple, footGround) };
    check("The purple words read at 4.5:1 or more where they sit", Object.values(ratios).every((ratio) => ratio >= 4.5), JSON.stringify({ ratios, laneGround, selectedGround, headerGround, footGround }));
    const sheetGround = await frame.evaluate(() => {
      const probe = document.createElement("i");
      document.body.append(probe);
      probe.style.color = "var(--hubble-sheet)";
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    });
    console.log(`  on the bare sheet (--hubble-sheet ${sheetGround}): ${contrast(purple, rgbOf(sheetGround))}:1`);
  }
  if (shots) await page.screenshot({ path: `${shots}/offline-purple.png`, clip: { x: 0, y: 0, width: 1400, height: 420 } });

  // A check circle switches Gone off in the frame of the press; then the worst is slow, in amber.
  const offRead = `(() => { const row = document.querySelector('#device-grid tr[data-row-id="seed-4"]'); const td = row.querySelector("td[data-column-id=enabled]"); return { off: row.dataset.off, circle: [...td.querySelectorAll("*")].map((item) => { const s = getComputedStyle(item); const b = getComputedStyle(item, "::before"); return [s.backgroundColor, s.borderColor, s.opacity, b.backgroundColor, b.opacity].join(" "); }).join("|") }; })()`;
  const off = await firstFrame(page, frame, cell(frame, "seed-4", "enabled"), offRead);
  check("The check circle and the dimmed row are drawn in the frame of the press, nothing easing", off.first.off === "true" && JSON.stringify(off.first) === JSON.stringify(off.settled) && off.running.length === 0, JSON.stringify(off));
  await wait(400);
  const amber = await frame.evaluate(() => {
    const fleet = document.getElementById("fleet-status");
    return { text: fleet.textContent, tone: fleet.dataset.tone, own: fleet.hasAttribute("data-hubble-own"), color: getComputedStyle(fleet).color, notes: [...document.querySelectorAll(".lane-offline")].map((item) => item.hidden), dim: getComputedStyle(document.querySelector('#device-grid tr[data-row-id="seed-4"] td[data-column-id=name] [data-own=off]')).color };
  });
  check("With no device offline the header is Hubble's amber for slow, and no purple count shows", amber.text === "3 of 3 online · 1 slow" && amber.tone === "attention" && !amber.own && amber.color === "rgb(216, 200, 91)" && amber.notes.every(Boolean), JSON.stringify(amber));
  check("A device switched off is dimmed, declared", amber.dim === "rgb(122, 122, 122)", amber.dim);

  // Picking rows by their numbers tints them in the frame of the press.
  const pickRead = `(() => { const tr = document.querySelector('#device-grid tr[data-row-id="seed-2"]'); const tint = getComputedStyle(tr, "::after"); const number = tr.cells[0].firstElementChild; return { tint: tint.content === "none" ? null : tint.backgroundColor + " " + tint.mixBlendMode, number: number ? getComputedStyle(number).backgroundColor + " " + getComputedStyle(number).color : null }; })()`;
  const pick = await firstFrame(page, frame, frame.locator('#device-grid tr[data-row-id="seed-2"] th[data-hubble-row-number]'), pickRead);
  await page.mouse.move(700, 790);
  await wait(200);
  const hostBox = await cell(frame, "seed-2", "host").boundingBox();
  const numberBox = await frame.locator('#device-grid tr[data-row-id="seed-2"] th[data-hubble-row-number]').boundingBox();
  const [tinted, numberGround] = await pixels(page, [[hostBox.x + hostBox.width - 6, hostBox.y + 5], [numberBox.x + 3, numberBox.y + 4]]);
  check(
    "A row picked by its number takes the selected row's tint, and its number the selected tint, in the frame of the press",
    pick.first.tint === "rgb(27, 40, 54) lighten" && pick.first.number === "rgb(42, 43, 44) rgb(244, 244, 244)" && JSON.stringify(pick.first) === JSON.stringify(pick.settled) && pick.running.length === 0 && near(tinted, [27, 40, 54]) && near(numberGround, [42, 43, 44]),
    JSON.stringify({ pick, tinted, numberGround }),
  );

  // Show last, a segment of Hubble's.
  const spanRead = `[...document.querySelectorAll("#span [role=radio]")].map((item) => item.getAttribute("aria-checked") + " " + getComputedStyle(item).backgroundColor + " " + getComputedStyle(item).color).join("|")`;
  const span = await firstFrame(page, frame, frame.getByRole("radio", { name: "1 hr" }), spanRead);
  hubbles("A Show last segment, and the one before it, are drawn in the frame of the press", span.first === span.settled && span.running.length === 0, JSON.stringify(span));
  await press(page, frame.getByRole("radio", { name: "10 min" }));

  // The focus ring: on the active cell, and on a button reached by Tab.
  await press(page, cell(frame, "seed-2", "host"));
  await wait(200);
  const active = await cell(frame, "seed-2", "host").boundingBox();
  const edge = await pixels(page, [[active.x, active.y + active.height / 2], [active.x + 1, active.y + active.height / 2], [active.x + 2, active.y + active.height / 2], [active.x + active.width - 6, active.y + 6]]);
  const inside = edge.pop();
  const ring = edge.sort((a, b) => contrast(b, inside) - contrast(a, inside))[0];
  check("The active cell has Hubble's ring", contrast(ring, inside) >= 3, JSON.stringify({ ring, inside, ratio: contrast(ring, inside) }));
  // From the page's title, which takes no focus, Tab goes to the first control.
  await press(page, frame.locator("[data-hubble-page-header-title]"));
  await page.keyboard.press("Tab");
  const focus = await frame.evaluate(() => {
    const element = document.activeElement;
    const style = getComputedStyle(element);
    return { name: element.getAttribute("aria-label") ?? element.textContent?.trim().slice(0, 20), visible: element.matches(":focus-visible"), outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`, shadow: style.boxShadow };
  });
  check("Tab shows the focus ring on the next control", focus.visible && ((focus.outline.split(" ")[0] !== "none" && Number.parseFloat(focus.outline.split(" ")[1]) > 0) || focus.shadow !== "none"), JSON.stringify(focus));

  // Every animation the page has, as drawn with motion.
  await press(page, cell(frame, "seed-1", "enabled"));
  await wait(1500);
  const motion = await frame.evaluate(() => {
    const fleet = document.getElementById("fleet-status");
    const before = getComputedStyle(fleet, "::before");
    const button = getComputedStyle(document.getElementById("colors"));
    const root = getComputedStyle(document.documentElement);
    return { header: fleet.textContent, dot: `${before.animationName} ${before.animationDuration}`, running: fleet.getAnimations({ subtree: true }).map((animation) => animation.animationName), control: `${button.transitionDuration}`, lane: root.getPropertyValue("--hubble-motion-lane").trim(), menu: root.getPropertyValue("--hubble-motion-menu").trim() };
  });
  const menuMotion = await menuOpens(page, frame);
  // A healthy status is still: all is well, so nothing moves (owner decision 31). Hubble breathes a dot only while busy.
  check("With motion: the healthy dot is still, controls 120 ms, the menu enters in 110 ms", motion.header === "2 of 2 online" && /^none\b/u.test(motion.dot) && motion.running.length === 0 && motion.control.split(", ").includes("0.12s") && menuMotion.some((item) => /^\S+ 0\.11s/u.test(item)), JSON.stringify({ motion, menuMotion }));
  check("No errors in the page", errors.length === 0, errors.slice(0, 3).join(" | "));
  await context.close();

  // The same with reduced motion: nothing moves.
  await simulate({ reset: true });
  const calm = await open("reduce");
  await press(calm.page, cell(calm.frame, "seed-4", "enabled"));
  await press(calm.page, cell(calm.frame, "seed-1", "enabled"));
  await wait(1500);
  const still = await calm.frame.evaluate(() => {
    const fleet = document.getElementById("fleet-status");
    const before = getComputedStyle(fleet, "::before");
    const button = getComputedStyle(document.getElementById("colors"));
    const root = getComputedStyle(document.documentElement);
    return { header: fleet.textContent, dot: before.animationName, control: `${button.transitionProperty} ${button.transitionDuration}`, lane: root.getPropertyValue("--hubble-motion-lane").trim(), running: document.getAnimations().filter((animation) => animation.playState === "running").map((animation) => animation.animationName ?? animation.transitionProperty) };
  });
  const stillMenu = await menuOpens(calm.page, calm.frame);
  check(
    "Under reduced motion the dot is still, controls and the menu have no motion, the lane's motion is 0 s",
    still.header === "2 of 2 online" && still.dot === "none" && still.control.split(/[ ,]+/u).filter((item) => /s$/u.test(item)).every((item) => item === "0s") && still.lane === "0s" && still.running.length === 0 && stillMenu.length === 0,
    JSON.stringify({ still, stillMenu, withMotion: { lane: motion.lane, menu: motion.menu } }),
  );
  check("No errors in the reduced-motion page", calm.errors.length === 0, calm.errors.slice(0, 3).join(" | "));
  await calm.context.close();
  await simulate({ reset: true });
} finally {
  await browser.close();
}
console.log(`${failed ? `${failed} failed` : "all passed"}${gaps ? `; ${gaps} in Hubble's pieces` : ""}`);
process.exit(failed ? 1 : 0);
