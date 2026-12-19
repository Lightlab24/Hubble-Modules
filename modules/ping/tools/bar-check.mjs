// Checks the Pinging row (0.7.1) with real input against a running `PING_PREVIEW_FAKE=1 pnpm preview`
// started with
// PING_PREVIEW_DEVICES="Core switch=10.192.54.1,Router=10.192.54.20,Camera A=10.192.60.11,Camera B=198.51.100.12,RIO 1=10.192.70.5,Spare=192.0.2.1"
// It sets up a Cameras lane with both cameras as another window would, then: the row is the first under
// the header and as wide as the page, with the page's switch, Ping all lanes, Ping every and Size, and
// no words of its own on what is paused; 8 bytes chosen reaches fping; Ping all lanes wakes when a
// lane or the page is paused, pressed with the save held, and a second edit before it lands; Undo; a
// failed save; a narrow window. Run it from a folder that has @playwright/test. Cropped pictures go to the folder
// given, or /tmp.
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

// The seeded list, then a Cameras lane holding both cameras.
await simulate({ reset: true });
await new Promise((resolve) => setTimeout(resolve, 300));
{
  const first = [{ id: "devices:devices", name: "Devices", sheetId: "devices" }];
  await save({ kind: "lanes", lanes: [...first, { id: "cams", name: "Cameras", sheetId: "devices" }], expected: first });
  const after = (await inspect()).document;
  const cams = ["seed-3", "seed-4"];
  const rest = after.devices.filter((row) => !cams.includes(row.id));
  await save({ kind: "rows", rows: [...rest, ...after.devices.filter((row) => cams.includes(row.id)).map((row) => ({ ...row, laneId: "cams" }))], expected: after.devices, moved: cams });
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
await page.waitForTimeout(2000);

/** The row as drawn: the page's switch, Ping all lanes, and any words of its own. */
const bar = () =>
  f.evaluate(() => {
    const row = document.querySelector("#pinging-bar");
    const button = document.querySelector("#ping-all-lanes");
    const toggle = document.querySelector('#pinging [role="switch"]');
    return {
      statuses: row.querySelectorAll("[data-hubble-status]").length,
      paused: /lanes? paused|nothing is being sent/iu.test(row.textContent),
      on: toggle?.getAttribute("aria-checked"),
      disabled: button.disabled,
      tip: button.getAttribute("data-hubble-tip"),
    };
  });
const lane = (id) =>
  f.evaluate((laneId) => {
    const head = document.querySelector(`#device-grid th.lane-head[data-lane-id="${laneId}"]`);
    return head?.querySelector('[role="switch"]')?.getAttribute("aria-checked");
  }, id);
const settle = (ms = 150) => page.waitForTimeout(ms);

// 1. Where the row is and what it holds.
{
  const layout = await f.evaluate(() => {
    const box = (element) => element.getBoundingClientRect();
    const head = document.querySelector("[data-hubble-page-header]");
    const header = box(head);
    const row = document.querySelector("#pinging-bar");
    const app = box(document.querySelector("#app"));
    const toolbar = document.querySelector('[aria-label="Ping controls"]');
    return {
      gap: Math.round(box(row).top - header.bottom),
      rowWidth: Math.round(box(row).width),
      appWidth: Math.round(app.width),
      first: head.parentElement.querySelector("[data-hubble-strip]") === row,
      holds: ["#pinging [role=switch]", "#ping-all-lanes", "#every", "#size"].every((selector) => row.querySelector(selector)),
      toolbarHolds: ["#every", "#size", "#pinging"].filter((selector) => toolbar.querySelector(selector)),
      switchLabel: document.querySelector("#pinging").textContent.replace(/\s+/gu, " ").trim(),
    };
  });
  check("The Pinging row sits right under the header, the page's first strip, as wide as the page", layout.gap === 0 && layout.first && layout.rowWidth === layout.appWidth, JSON.stringify(layout));
  check("It holds the page's switch, Ping all lanes, Ping every and Size; the toolbar under it none of them", layout.holds && layout.toolbarHolds.length === 0, JSON.stringify(layout));
  const now = await bar();
  check("Every lane pinging: the switch On, no words on what is paused, and Ping all lanes dimmed with why", now.statuses === 0 && !now.paused && now.on === "true" && now.disabled && now.tip === "Every lane is pinging", JSON.stringify(now));
  await frame.locator("#pinging-bar").screenshot({ path: `${shots}/ping-bar-on.png` });
  await page.screenshot({ path: `${shots}/ping-top-on.png`, clip: { x: 0, y: 0, width: 1500, height: 200 } });
}

// 2. 8 bytes, first in the Size list, reaches fping.
{
  const options = await frame.locator("#size option").allTextContents();
  check("Size offers 8 bytes first, then 32", options[0] === "8 bytes" && options[1] === "32 bytes", JSON.stringify(options));
  await frame.locator("#size").selectOption({ label: "8 bytes" });
  await page.waitForTimeout(2500);
  const now = await inspect();
  const footer = await f.evaluate(() => document.querySelector("#data-use").textContent);
  check("8 bytes is saved and fping is started with -b 8", now.document.settings.sizeBytes === 8 && now.pingBytes === 8, JSON.stringify({ size: now.document.settings.sizeBytes, bytes: now.pingBytes }));
  check("The footer says 8 bytes every 1 s", /6 devices · 8 bytes every 1 s/u.test(footer), footer);
  check("Every device still answers at 8 bytes", now.state?.values?.checked === 6, JSON.stringify(now.state?.values));
}

// 3. One lane paused, then the page's own switch: the row says so, and Ping all lanes wakes.
await frame.getByRole("switch", { name: "Ping the devices in Cameras" }).click();
await page.waitForTimeout(800);
{
  const now = await bar();
  check("Cameras paused: the row says nothing of it, and Ping all lanes can be pressed", now.statuses === 0 && !now.paused && !now.disabled && now.tip === "Turns on the paused lane", JSON.stringify(now));
  await frame.locator("#pinging-bar").screenshot({ path: `${shots}/ping-bar-lane-paused.png` });
}
await frame.locator("#pinging").getByRole("switch").click();
await page.waitForTimeout(800);
{
  const now = await bar();
  check("The page's switch off: the switch reads Paused, and Ping all lanes says it turns Pinging on too", !now.paused && now.on === "false" && !now.disabled && now.tip === "Turns Pinging on, and the paused lane", JSON.stringify(now));
  check("…and fping is stopped", (await inspect()).document.settings.pinging === false);
  await frame.locator("#pinging-bar").screenshot({ path: `${shots}/ping-bar-paused.png` });
}

// 4. Ping all lanes with the saves held: everything on at once, and a second edit before they land.
await simulate({ holdSaves: true });
await frame.getByRole("button", { name: "Ping all lanes" }).click();
await settle();
{
  const now = await bar();
  const saved = (await inspect()).document;
  check(
    "The press shows at once, before any save lands: the switch On, Cameras on, the button dimmed",
    now.on === "true" && (await lane("cams")) === "true" && now.disabled && saved.settings.pinging === false,
    JSON.stringify({ now, cams: await lane("cams"), savedPinging: saved.settings.pinging }),
  );
}
await frame.getByRole("switch", { name: "Ping the devices in Devices" }).click();
await settle();
{
  const now = await bar();
  check("A second edit before the saves land (Devices paused) shows at once too, and Ping all lanes wakes", !now.disabled && (await lane("devices:devices")) === "false" && (await lane("cams")) === "true", JSON.stringify(now));
}
await simulate({ releaseSaves: true });
await page.waitForTimeout(2500);
{
  const now = await inspect();
  const lanes = Object.fromEntries((now.document.lanes ?? []).map((item) => [item.id, item.paused === true]));
  check("All three land in order: Pinging on, Cameras on, Devices paused", now.document.settings.pinging === true && lanes.cams === false && lanes["devices:devices"] === true, JSON.stringify({ pinging: now.document.settings.pinging, lanes }));
  check("fping is sent only the cameras' addresses", now.pinging.length === 2 && now.pinging.includes("10.192.60.11") && now.pinging.includes("198.51.100.12"), JSON.stringify(now.pinging));
}

// 5. Undo takes Ping all lanes back as one step.
await frame.getByRole("button", { name: "Ping all lanes" }).click();
await page.waitForTimeout(800);
check("Ping all lanes again: Devices on", (await lane("devices:devices")) === "true" && (await bar()).disabled);
// Undo is the sheet's: a cell takes the keyboard first.
await frame.locator('#device-grid tbody td[data-device-id="seed-2"][data-column-id="status"]').click();
await page.keyboard.press("Meta+z");
await page.waitForTimeout(1000);
{
  const saved = (await inspect()).document.lanes?.find((item) => item.id === "devices:devices");
  check("⌘Z puts Devices back to paused, as it was before the press", (await lane("devices:devices")) === "false" && saved?.paused === true, JSON.stringify({ drawn: await lane("devices:devices"), saved }));
}

// 6. A save that fails puts the lane back and says so.
if (await frame.getByRole("button", { name: "Ping all lanes" }).isEnabled()) await simulate({ failNextSave: true });
await frame.getByRole("button", { name: "Ping all lanes" }).click();
await page.waitForTimeout(1500);
{
  const now = await bar();
  const saved = (await inspect()).document.lanes?.find((item) => item.id === "devices:devices");
  const toast = await frame.locator("[data-hubble-toast], [role=alert]").allTextContents().catch(() => []);
  check("A failed save puts Devices back to paused and Ping all lanes back to pressable", (await lane("devices:devices")) === "false" && saved?.paused === true && !now.disabled, JSON.stringify({ now, saved }));
  check("…and a failure toast says so", toast.join(" ").length > 0 || (await page.locator("text=/save|couldn|failed/i").count()) > 0, JSON.stringify(toast));
}

// 7. A narrow window: the row wraps by group, nothing is cut off.
await page.setViewportSize({ width: 640, height: 620 });
await page.waitForTimeout(800);
{
  const fit = await f.evaluate(() => {
    const row = document.querySelector("#pinging-bar");
    const box = row.getBoundingClientRect();
    const cut = [...row.querySelectorAll("button, select, [role=switch]")].filter((element) => {
      const item = element.getBoundingClientRect();
      return item.right > box.right + 0.5 || item.left < box.left - 0.5;
    });
    return { width: Math.round(box.width), scroll: row.scrollWidth, client: row.clientWidth, height: Math.round(box.height), cut: cut.map((element) => element.id || element.textContent.trim()) };
  });
  check("At 640 px the row keeps every control inside the window", fit.cut.length === 0 && fit.scroll <= fit.client + 1, JSON.stringify(fit));
  await frame.locator("#pinging-bar").screenshot({ path: `${shots}/ping-bar-narrow.png` });
}

check("No page errors", errors.length === 0, errors.join(" | "));
await browser.close();
const failed = results.filter((item) => !item.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
