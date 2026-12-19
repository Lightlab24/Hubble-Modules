// Checks a lane's own Pinging switch and the Status and Now columns with real input against a running
// `PING_PREVIEW_FAKE=1 pnpm preview` started with
// PING_PREVIEW_DEVICES="Core switch=10.192.54.1,Router=10.192.54.20,Camera A=10.192.60.11,Camera B=198.51.100.12,RIO 1=10.192.70.5,Spare=192.0.2.1"
// (198.51.100.x answers in about 150 ms, 192.0.2.x never). It sets up a Cameras lane with both
// cameras and the Colors editor's times as another window would, then: Online in bold green for a
// device over its limit, Now in its bar's colour, the lane's switch pressed with the save held and a
// second edit before it lands, fping's addresses, no alert while paused, Undo, and a failed save.
// Run it from a folder that has @playwright/test. Cropped pictures go to the folder given, or /tmp.
import { createRequire } from "node:module";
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
/** A change saved as another window would save it. */
async function save(operation) {
  const reply = await (await fetch(`${base}/__rpc`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ commandId: "save", value: { operation } }) })).json();
  if (reply.error) throw Error(reply.error);
}
const rgb = (hex) => `rgb(${[1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)).join(", ")})`;
const LEVELS = { green: "#63BC9C", yellow: "#E6D35C", orange: "#F08A4B", red: "#E5766A" };
const BANDS = { green: 1, yellow: 10, orange: 100 };
const levelOf = (ms) => (ms <= BANDS.green ? "green" : ms <= BANDS.yellow ? "yellow" : ms <= BANDS.orange ? "orange" : "red");

// The seeded list, then a Cameras lane holding both cameras, Camera B alerting over 100 ms, and the bar colours' times.
await simulate({ reset: true });
await new Promise((resolve) => setTimeout(resolve, 300));
{
  const { document } = await inspect();
  const first = [{ id: "devices:devices", name: "Devices", sheetId: "devices" }];
  await save({ kind: "lanes", lanes: [...first, { id: "cams", name: "Cameras", sheetId: "devices" }], expected: first });
  const after = (await inspect()).document;
  const cams = ["seed-3", "seed-4"];
  const rest = after.devices.filter((row) => !cams.includes(row.id));
  await save({ kind: "rows", rows: [...rest, ...after.devices.filter((row) => cams.includes(row.id)).map((row) => ({ ...row, laneId: "cams" }))], expected: after.devices, moved: cams });
  await save({ kind: "edit", edits: [{ rowId: "seed-4", columnId: "over", value: "100", expected: "" }] });
  await save({ kind: "view", view: { ...document.view, bands: BANDS }, expected: document.view });
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 620 }, deviceScaleFactor: 2 });
const errors = [];
page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
page.on("pageerror", (error) => errors.push(String(error)));
await page.goto(base);
const frame = page.frameLocator("iframe");
await frame.locator("#loading").waitFor({ state: "hidden" });
const f = page.frames().find((item) => item !== page.mainFrame());
await page.waitForTimeout(2500);

/** A device's Status and Now as drawn: the words, their colour and weight, and the lane's header and footer. */
const cellsOf = (device) =>
  f.evaluate((id) => {
    const cell = (column) => document.querySelector(`#device-grid tbody td[data-device-id="${id}"][data-column-id="${column}"]`);
    const look = (element) => (element ? { text: element.textContent.trim(), color: getComputedStyle(element).color, weight: getComputedStyle(element).fontWeight } : null);
    const status = cell("status");
    const now = cell("now");
    return { status: look(status?.querySelector("[data-own]") ?? status), dot: status?.getAttribute("data-hubble-cell-status") ?? null, now: look(now?.querySelector("[data-own]") ?? now) };
  }, device);
const lane = (id) =>
  f.evaluate((laneId) => {
    const head = document.querySelector(`#device-grid th.lane-head[data-lane-id="${laneId}"]`);
    const toggle = head?.querySelector('[role="switch"]');
    const foot = document.querySelector(`#device-grid td.lane-under[data-lane-id="${laneId}"] .lane-foot`);
    return { head: head?.textContent.replace(/\s+/gu, " ").trim(), on: toggle?.getAttribute("aria-checked"), label: toggle?.getAttribute("aria-label"), foot: foot?.textContent.replace(/\s+/gu, " ").trim() };
  }, id);
const header = () => f.evaluate(() => document.querySelector("#fleet-status")?.textContent.trim());

// 1. Online in Hubble's healthy green and bold, however slowly it answers; Now in its bar's colour.
{
  const b = await cellsOf("seed-4");
  const logs = (await inspect()).logs.map((item) => item.message);
  check("Camera B answers over its 100 ms limit: the alert is still raised", logs.some((line) => /Camera B .* over its 100 ms limit/u.test(line)), JSON.stringify(logs));
  check("…and its Status still reads Online, in #10a37f at weight 600, over Hubble's healthy dot", b.status?.text === "Online" && b.status.color === rgb("#10A37F") && b.status.weight === "600" && b.dot === "healthy", JSON.stringify(b));
  check("Its Now is red, the timeline's colour for an answer over 100 ms", b.now?.color === rgb(LEVELS.red) && Number.parseFloat(b.now.text) > 100, JSON.stringify(b.now));
  const router = await cellsOf("seed-2");
  const ms = Number.parseFloat(router.now?.text ?? "");
  check("Router's Now takes its level's colour for the time it shows", router.now?.color === rgb(LEVELS[levelOf(ms)]), `${router.now?.text} ${router.now?.color} ≈ ${levelOf(ms)}`);
  const spare = await cellsOf("seed-6");
  check("A device that does not answer is still Offline", spare.status?.text === "Offline", JSON.stringify(spare.status));
  // Ping's "1 offline" after Hubble's words in the lane's name: after the lane's switch too, never over it.
  const clear = await f.evaluate(() => {
    const head = document.querySelector('#device-grid th.lane-head[data-lane-id="devices:devices"]');
    const toggle = head.querySelector('[role="switch"]').getBoundingClientRect();
    const note = head.querySelector(".lane-offline").getBoundingClientRect();
    return { switchRight: Math.round(toggle.right), noteLeft: Math.round(note.left), note: head.querySelector(".lane-offline").textContent };
  });
  check("The lane's offline count starts after its switch", clear.note === "1 offline" && clear.noteLeft >= clear.switchRight, JSON.stringify(clear));
  await frame.locator("#device-grid").screenshot({ path: `${shots}/ping-before-pause.png` });
}

// 2. The Cameras lane's switch, pressed with the save held: drawn at once, and a second edit before it lands.
const before = await inspect();
check("Before: fping is sent all six addresses", before.pinging.length === 6, JSON.stringify(before.pinging));
await simulate({ holdSaves: true });
await frame.getByRole("switch", { name: "Ping the devices in Cameras" }).click();
await page.waitForTimeout(150);
{
  const cams = await lane("cams");
  const a = await cellsOf("seed-3");
  check("The press shows at once: the switch off, the lane's strip Paused, its cameras Paused, before the save lands", cams.on === "false" && /Paused/u.test(cams.foot) && a.status?.text === "Paused" && (await inspect()).document.lanes?.find((item) => item.id === "cams")?.paused === undefined, JSON.stringify({ cams, a }));
  check("A toast offers Undo", await frame.getByText("Pinging paused for Cameras").isVisible().catch(() => false));
}
await frame.getByRole("button", { name: "Collapse Cameras" }).click();
await page.waitForTimeout(150);
await simulate({ releaseSaves: true });
await page.waitForTimeout(800);
{
  const saved = (await inspect()).document.lanes?.find((item) => item.id === "cams");
  check("Both saves land: Cameras is paused and collapsed", saved?.paused === true && saved?.collapsed === true, JSON.stringify(saved));
  await frame.getByRole("button", { name: "Expand Cameras" }).click();
  await page.waitForTimeout(600);
}
{
  const logsBefore = (await inspect()).logs.length;
  await page.waitForTimeout(3500);
  const now = await inspect();
  check("fping is no longer sent the cameras' addresses, and the other lane goes on", now.pinging.length === 4 && !now.pinging.includes("10.192.60.11") && !now.pinging.includes("198.51.100.12"), JSON.stringify(now.pinging));
  const fresh = now.logs.slice(logsBefore).map((item) => item.message);
  check("No alert about a paused camera while it is paused", !fresh.some((line) => /Camera/u.test(line)), JSON.stringify(fresh));
  check("The worker counts only the devices still pinged", now.state?.values?.checked === 4, JSON.stringify(now.state?.values));
  const b = await cellsOf("seed-4");
  check("Camera B reads Paused, not Offline, with no Now", b.status?.text === "Paused" && b.dot === "off" && !b.now?.text, JSON.stringify(b));
  check("The page's status counts the paused cameras", /2 paused/u.test(await header()), await header());
  const cams = await lane("cams");
  check("The lane's strip says its devices are paused", /2 devices · Paused/u.test(cams.foot ?? ""), JSON.stringify(cams));
  check("The other lane says nothing of a pause and keeps its switch on", (await lane("devices:devices")).on === "true" && !/Paused/u.test((await lane("devices:devices")).head ?? ""), JSON.stringify(await lane("devices:devices")));
  await frame.locator("#device-grid").screenshot({ path: `${shots}/ping-cameras-paused.png` });
}

// 3. The switch pressed again pings the lane again; switched off once more, the toast's Undo puts it back on.
await frame.getByRole("switch", { name: "Ping the devices in Cameras" }).click();
await page.waitForTimeout(2500);
{
  const now = await inspect();
  const saved = now.document.lanes?.find((item) => item.id === "cams");
  check("Switched on again: saved as nothing, and fping is sent the cameras again", saved && !("paused" in saved) && now.pinging.includes("10.192.60.11") && now.pinging.includes("198.51.100.12"), JSON.stringify({ saved, pinging: now.pinging }));
  const b = await cellsOf("seed-4");
  check("Camera B reads Online again once it answers, its Now red", b.status?.text === "Online" && b.now?.color === rgb(LEVELS.red), JSON.stringify(b));
  const fresh = now.logs.map((item) => item.message).filter((line) => /Camera/u.test(line) && /stopped answering/u.test(line));
  check("Switching on raises no lost alert for the time it was paused", fresh.length === 0, JSON.stringify(fresh));
}
await frame.getByRole("switch", { name: "Ping the devices in Cameras" }).click();
await page.waitForTimeout(600);
await frame.getByRole("button", { name: "Undo" }).click();
await page.waitForTimeout(1200);
{
  const saved = (await inspect()).document.lanes?.find((item) => item.id === "cams");
  check("The toast's Undo switches the lane back on", saved && !("paused" in saved) && (await lane("cams")).on === "true", JSON.stringify(saved));
}

// 4. A save that fails puts the switch back and says so.
await simulate({ failNextSave: true });
await frame.getByRole("switch", { name: "Ping the devices in Cameras" }).click();
await page.waitForTimeout(1200);
{
  const saved = (await inspect()).document.lanes?.find((item) => item.id === "cams");
  check("A failed save puts the switch back on and the cameras back to Online", (await lane("cams")).on === "true" && !saved?.paused && (await cellsOf("seed-3")).status?.text === "Online", JSON.stringify({ lane: await lane("cams"), saved }));
}

// 5. Switching a lane off and on moves nothing in its header: no dot comes before its name.
{
  const header = (laneId) =>
    f.evaluate((id) => {
      const head = document.querySelector(`#device-grid th.lane-head[data-lane-id="${id}"]`);
      // From the lane's own left edge, so two lanes can be compared.
      const left = (selector) => Math.round(head.querySelector(selector).getBoundingClientRect().left - head.getBoundingClientRect().left);
      return { name: left(".lane-slot [class*=lane-name]"), switch: left('[role="switch"]'), dots: head.querySelectorAll('.lane-slot [role="img"]').length };
    }, laneId);
  const on = await header("devices:devices");
  await frame.getByRole("switch", { name: "Ping the devices in Devices" }).click();
  await page.waitForTimeout(800);
  const off = await header("devices:devices");
  await frame.getByRole("switch", { name: "Ping the devices in Devices" }).click();
  await page.waitForTimeout(800);
  const back = await header("devices:devices");
  check("A lane switched off and on keeps its name and switch where they were, with no dot added", off.dots === 0 && off.name === on.name && off.switch === on.switch && back.name === on.name && back.switch === on.switch, JSON.stringify({ on, off, back }));
  // Cameras has Camera B over its limit and Camera A answering: once a lane with a slow device, or one whose devices all
  // answered, had Hubble's amber or green dot before its name. No lane has one now, so nothing moves when they change.
  const cameras = await header("cams");
  const lanes = await f.evaluate(() => [...document.querySelectorAll('#device-grid th.lane-head .lane-slot [role="img"]')].length);
  check("No lane draws a dot before its name, the slow one included, and the strip still says what is slow", lanes === 0 && cameras.name === on.name && /1 slow/u.test((await lane("cams")).foot ?? ""), JSON.stringify({ cameras, lanes, foot: (await lane("cams")).foot }));
}

check("No page errors", errors.length === 0, errors.join(" | "));
await browser.close();
const failed = results.filter((item) => !item.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
