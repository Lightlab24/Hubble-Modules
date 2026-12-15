// Checks panes, the timeline as a pane on the right and the new Auto with real input, against a
// running preview started with PING_PREVIEW_FAKE=1 and
// PING_PREVIEW_DEVICES="$(node tools/panes-check.mjs --devices)", and nothing saved yet:
// Add pane and Close pane, each pane on a sheet of its own with a list that scrolls on its own,
// the pane Add device and the Devices box work on, a held save with a second edit and a failed
// save in a second pane, switching a pane's sheet, the right-click menu on the timeline, a window
// too narrow for it, a reload, and Auto at about four times the average answer.
// Run it from a folder that has @playwright/test. Screenshots go to the folder given, or /tmp.
import { createRequire } from "node:module";

const devices = [
  ...Array.from({ length: 9 }, (_, index) => `Cameras/Camera ${index + 1}=10.20.100.${101 + index}`),
  ...Array.from({ length: 7 }, (_, index) => `RIOs/RIO ${index + 1}=10.20.110.${11 + index}`),
  ...Array.from({ length: 24 }, (_, index) => `Network/Switch ${index + 1}=10.20.1.${index + 2}`),
].join(",");
if (process.argv[2] === "--devices") {
  console.log(devices);
  process.exit(0);
}

// Playwright comes from the folder it is run in, as this module doesn't carry it.
const { chromium } = createRequire(`${process.cwd()}/`)("@playwright/test");
const shots = process.argv[2] || "/tmp";
const base = `http://127.0.0.1:${process.env.PING_PREVIEW_PORT || 43191}`;
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
};
const inspect = async () => (await fetch(`${base}/__inspect`)).json();
const simulate = (body) => fetch(`${base}/__simulate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const sheetOfDevice = (document, name) => {
  const row = document.devices.find((item) => item.values.name === name);
  return document.sheets.find((sheet) => sheet.id === row?.sheetId)?.name ?? document.sheets[0].name;
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1368, height: 910 }, deviceScaleFactor: 2 });
const errors = [];
page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
async function open() {
  await page.goto(base);
  await page.frameLocator("iframe").locator("#loading").waitFor({ state: "hidden" });
  await page.waitForTimeout(900);
  return page.frames().find((item) => item !== page.mainFrame());
}
await simulate({ releaseSaves: true });
await simulate({ reset: true });
let f = await open();
const frame = page.frameLocator("iframe");
const pane = (n) => frame.locator(`.pane:nth-child(${n})`);
const paneNames = () => f.evaluate(() => [...document.querySelectorAll(".pane")].map((section) => [...section.querySelectorAll("tbody td[data-column-id=name]:not([data-free])")].map((cell) => cell.textContent.trim())));
const paneSheets = () => f.evaluate(() => [...document.querySelectorAll(".pane")].map((section) => section.querySelector("[role=tab][aria-selected=true]")?.textContent.replace(/\d+$/u, "").trim()));
const box = async (locator) => locator.boundingBox();
const counter = () => frame.locator("#device-count").inputValue();
const target = () => f.evaluate(() => {
  const node = document.getElementById("pane-target");
  return node.hidden ? "" : node.textContent;
});
const timelineName = () => frame.locator("#tl-name").textContent();
const cell = (n, name, column) => pane(n).locator(`tr:has(td[data-column-id=name]:text-is("${name}")) td[data-column-id=${column}]`);
/** Time from a press to the first frame drawn once `done` holds in the page, in ms, measured in the page. */
async function pressToPixels(locator, done) {
  await f.evaluate((source) => {
    const ready = new Function(`return (${source})()`);
    window.__pressed = undefined;
    window.__drawn = undefined;
    addEventListener("pointerdown", () => (window.__pressed = performance.now()), { capture: true, once: true });
    const watch = () => {
      if (window.__pressed !== undefined && ready()) requestAnimationFrame(() => (window.__drawn = performance.now()));
      else requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  }, done.toString());
  await locator.click();
  await f.waitForFunction(() => window.__drawn !== undefined, null, { timeout: 5000 });
  return f.evaluate(() => Math.round(window.__drawn - window.__pressed));
}

// 1. One pane to start: Cameras, with Add pane and no ×.
check("Starts with one pane, on Cameras", JSON.stringify(await paneSheets()) === '["Cameras"]' && (await paneNames())[0].length === 9, JSON.stringify(await paneSheets()));
check("One pane has Add pane and no ×, and the Devices box says nothing more", (await pane(1).locator(".add-pane").isVisible()) && !(await pane(1).locator(".pane-close").isVisible()) && (await target()) === "" && (await counter()) === "9");

// 2. Add pane: RIOs opens beside Cameras at once.
const addMs = await pressToPixels(pane(1).locator(".add-pane"), () => document.querySelectorAll(".pane").length === 2 && document.querySelectorAll(".pane:nth-child(2) tbody tr.device-row").length > 0);
const [left, right] = [await box(pane(1)), await box(pane(2))];
check("Add pane opens RIOs, the first sheet no pane shows, beside Cameras", JSON.stringify(await paneSheets()) === '["Cameras","RIOs"]' && Math.abs(left.y - right.y) < 1 && right.x >= left.x + left.width - 1 && Math.abs(left.width - right.width) < 2, `${addMs} ms press to pixels; ${Math.round(left.width)} and ${Math.round(right.width)} px wide`);
check("Add pane draws in under 100 ms", addMs < 100, `${addMs} ms`);
check("The new pane is the active one: the Devices box counts RIOs", (await counter()) === "7" && (await target()) === "on RIOs" && (await pane(2).getAttribute("data-active")) === "true");
check("Add pane moves to the last pane; each pane has ×", !(await pane(1).locator(".add-pane").isVisible()) && (await pane(2).locator(".add-pane").isVisible()) && (await pane(1).locator(".pane-close").isVisible()));
await page.screenshot({ path: `${shots}/ping-panes-two.png` });

// 3. A third pane on Network, whose 24 devices scroll on their own.
await pane(2).locator(".add-pane").click();
await page.waitForTimeout(300);
check("A third pane opens on Network", JSON.stringify(await paneSheets()) === '["Cameras","RIOs","Network"]' && (await paneNames())[2].length === 24);
await pane(3).locator(".sheet-scroll").hover();
await page.mouse.wheel(0, 500);
await page.waitForTimeout(300);
const scrolls = await f.evaluate(() => [...document.querySelectorAll(".pane .sheet-scroll")].map((item) => Math.round(item.scrollTop)));
const header = await f.evaluate(() => {
  const scroller = document.querySelector(".pane:nth-child(3) .sheet-scroll");
  return Math.round(scroller.querySelector("thead th").getBoundingClientRect().top - scroller.getBoundingClientRect().top);
});
check("The Network pane scrolls on its own; the others stay put", scrolls[2] > 0 && scrolls[0] === 0 && scrolls[1] === 0, JSON.stringify(scrolls));
check("Its column headers stay at the top as it scrolls", header === 0, `${header} px from the top`);
await page.screenshot({ path: `${shots}/ping-panes-three.png` });

// 4. The pane last clicked is the one Add device and the Devices box work on, and the timeline follows the device clicked.
await cell(1, "Camera 4", "host").click();
await page.waitForTimeout(250);
check("Clicking Camera 4 makes Cameras the active pane and shows Camera 4", (await counter()) === "9" && (await target()) === "on Cameras" && (await timelineName()) === "Camera 4" && (await pane(1).getAttribute("data-active")) === "true" && (await pane(2).getAttribute("data-active")) === "false");
await cell(2, "RIO 2", "host").click();
await page.waitForTimeout(250);
check("Clicking RIO 2 in the next pane moves both", (await counter()) === "7" && (await target()) === "on RIOs" && (await timelineName()) === "RIO 2");

// 5. Add device in the RIOs pane while its save is held, then a second edit before the first lands.
await simulate({ holdSaves: true });
const addDeviceMs = await pressToPixels(frame.locator("#add-device"), () => document.querySelectorAll(".pane:nth-child(2) tbody tr.device-row").length === 8);
const heldNames = (await paneNames())[1];
check("Add device puts a row in the RIOs pane at once while its save is held", heldNames.length === 8 && (await counter()) === "8" && (await paneNames())[0].length === 9, `${addDeviceMs} ms press to pixels, ${heldNames.at(-1)}`);
await page.keyboard.type("10.20.110.99");
await page.keyboard.press("Enter");
await page.waitForTimeout(200);
const typed = await pane(2).locator("tbody tr.device-row:nth-child(8) td[data-column-id=host]").textContent();
check("A second edit on the new row shows before the first save lands", typed.trim() === "10.20.110.99", typed);
await simulate({ releaseSaves: true });
await page.waitForTimeout(800);
let saved = (await inspect()).document;
const added = saved.devices.find((row) => row.values.host === "10.20.110.99");
check("Both land: the new device is on RIOs with its address", !!added && sheetOfDevice(saved, added.values.name) === "RIOs", added ? `${added.values.name} on ${sheetOfDevice(saved, added.values.name)}` : "not saved");

// 6. A failed save takes its row back off, and the pane stays usable.
await simulate({ failNextSave: true });
await frame.locator("#add-device").click();
await page.waitForTimeout(800);
check("A failed Add device takes its row back off the RIOs pane", (await paneNames())[1].length === 8 && (await counter()) === "8");

// 7. A pane's own sheet tabs change only that pane.
await pane(3).getByRole("tab", { name: /^Cameras/u }).click();
await page.waitForTimeout(300);
check("Picking Cameras in the third pane changes only that pane", JSON.stringify(await paneSheets()) === '["Cameras","RIOs","Cameras"]' && (await counter()) === "9");
const remembered = (await inspect()).place;
check("Each pane's sheet is this window's own, not the list's", JSON.stringify([remembered.sheetId, ...(remembered.panes ?? [])]) === JSON.stringify(["sheet-1", "sheet-2", "sheet-1"]) && (await inspect()).document.view.sheetId === undefined, JSON.stringify(remembered));

// 8. × closes a pane; its sheet and devices stay.
await pane(3).locator(".pane-close").click();
await page.waitForTimeout(300);
const afterClose = await inspect();
check("× closes the third pane and keeps its sheet", JSON.stringify(await paneSheets()) === '["Cameras","RIOs"]' && afterClose.document.sheets.length === 3 && JSON.stringify(afterClose.place.panes) === '["sheet-2"]', JSON.stringify(afterClose.place));

// 9. Right-click the timeline: it moves to a pane on the right, as tall as the panes.
const work = await box(frame.locator("#work"));
await frame.locator("#chart").click({ button: "right", position: { x: 300, y: 60 } });
await frame.getByRole("menuitem", { name: "Move to a pane on the right" }).click();
await page.waitForTimeout(500);
const [panesBox, timelineBox] = [await box(frame.locator("#panes")), await box(frame.locator("#timeline"))];
const chart = await box(frame.locator("#chart"));
check(
  "The timeline moves to a pane on the right, as tall as the panes",
  Math.abs(timelineBox.x - (panesBox.x + panesBox.width)) < 2 && Math.abs(timelineBox.height - work.height) < 2 && Math.abs(panesBox.height - work.height) < 2 && chart.height > 300,
  `panes ${Math.round(panesBox.width)} px wide, timeline ${Math.round(timelineBox.width)}×${Math.round(timelineBox.height)}, bars ${Math.round(chart.height)} px tall`,
);
check("On the right it has no grip, and its controls show", !(await frame.locator("#tl-grip").isVisible()) && (await frame.locator("#scale-auto").isVisible()) && (await frame.locator("#clear-history").isVisible()));
check("Each pane of sheets keeps its own width", Math.abs((await box(pane(1))).width - (await box(pane(2))).width) < 2 && Math.abs((await box(pane(1))).width - timelineBox.width) < 40, `${Math.round((await box(pane(1))).width)} px`);
check("Where the timeline is, is this window's own", (await inspect()).place.dock === "right");
await page.screenshot({ path: `${shots}/ping-panes-timeline-right.png` });

// 10. A window too narrow keeps it under the panes, and it goes back once wider.
await page.setViewportSize({ width: 560, height: 910 });
await page.waitForTimeout(400);
const narrow = await box(frame.locator("#timeline"));
const narrowPanes = await box(frame.locator("#panes"));
check("A window too narrow for it shows the timeline under the panes", narrow.y >= narrowPanes.y + narrowPanes.height - 2 && (await f.evaluate(() => document.getElementById("app").dataset.dock)) === "bottom");
await page.setViewportSize({ width: 1368, height: 910 });
await page.waitForTimeout(400);
check("Wider again, it is back on the right", (await f.evaluate(() => document.getElementById("app").dataset.dock)) === "right");

// 11. A reload opens where the window was left: two panes, the timeline on the right.
f = await open();
check("A reload opens with the same panes and the timeline on the right", JSON.stringify(await paneSheets()) === '["Cameras","RIOs"]' && (await f.evaluate(() => document.getElementById("app").dataset.dock)) === "right");

// 12. Right-click again: back under the sheets, with its grip.
await frame.locator("#chart").click({ button: "right", position: { x: 200, y: 80 } });
await frame.getByRole("menuitem", { name: "Move back under the sheets" }).click();
await page.waitForTimeout(500);
const [backPanes, backTimeline] = [await box(frame.locator("#panes")), await box(frame.locator("#timeline"))];
check("Move back under the sheets puts it under the panes, full width, with its grip", backTimeline.y >= backPanes.y + backPanes.height - 2 && Math.abs(backTimeline.width - backPanes.width) < 2 && (await frame.locator("#tl-grip").isVisible()) && !(await inspect()).place.dock);
await page.screenshot({ path: `${shots}/ping-panes-timeline-under.png` });

// 13. Auto: the fake answers about 0.8 ms with spikes up to 26 ms, so the top is the round number at
// or above four times the average on show (4 or 5 ms), never a spike's.
await cell(1, "Camera 1", "host").click();
await page.waitForTimeout(1500);
const scale = await f.evaluate(() => {
  const stat = (label) => Number([...document.querySelectorAll("#tl-stats > span")].find((item) => item.textContent.startsWith(label))?.lastElementChild.textContent.replace(/[^\d.]/gu, ""));
  return { auto: document.getElementById("scale").dataset.auto, top: Number(document.querySelector("#scale [role=spinbutton]")?.value), average: stat("Average"), worst: stat("Worst") };
});
check(
  "Auto sets the top at the round number over four times the average answer, under the spikes",
  scale.auto === "true" && scale.top >= 4 * scale.average * 0.95 && scale.top <= 6.5 * scale.average && scale.top < scale.worst,
  JSON.stringify(scale),
);
await page.screenshot({ path: `${shots}/ping-auto-scale.png` });

check("No errors in the console", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
const failed = results.filter((result) => !result.ok);
console.log(`${results.length - failed.length} of ${results.length} passed`);
process.exit(failed.length ? 1 : 0);
