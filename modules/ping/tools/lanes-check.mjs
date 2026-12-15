// Checks lanes with real input against a running `PING_PREVIEW_FAKE=1 pnpm preview` started with
// PING_PREVIEW_DEVICES="Core switch=10.192.54.1,Router=10.192.54.20,Camera A=10.192.60.11,Camera B=10.192.60.12,RIO 1=10.192.70.5,Spare=192.0.2.1"
// and nothing saved yet: adding and naming a lane, a device in it, moving devices to it, collapsing
// it with Hubble's collapse box, the columns it keeps, Match all lanes, a held save with a second
// edit, Undo, and removing a lane.
// Run it from a folder that has @playwright/test. Screenshots go to the folder given, or /tmp.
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
const doc = async () => (await (await fetch(`${base}/__inspect`)).json()).document;
const simulate = (body) => fetch(`${base}/__simulate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
/** Each lane's name and its devices' names, as saved. */
const saved = (d) => {
  const lanes = d.lanes ?? [{ id: "devices:devices", name: "Devices" }];
  return lanes.map((lane, index) => ({
    name: lane.name,
    collapsed: lane.collapsed === true,
    kept: lane.kept ?? ["status"],
    devices: d.devices.filter((row) => (lanes.some((item) => item.id === row.laneId) ? row.laneId === lane.id : index === 0)).map((row) => row.values.name),
  }));
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 820 }, deviceScaleFactor: 2 });
const errors = [];
page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
page.on("pageerror", (error) => errors.push(String(error)));
await page.goto(base);
const frame = page.frameLocator("iframe");
await frame.locator("#loading").waitFor({ state: "hidden" });
const f = page.frames().find((item) => item !== page.mainFrame());
await page.waitForTimeout(1200);

/** What is drawn: each lane's name as Hubble's header says it, its column names and its devices' names. */
const drawn = () =>
  f.evaluate(() =>
    [...document.querySelectorAll("#device-grid thead th.lane-head")].map((head) => {
      const id = head.dataset.laneId;
      return {
        head: head.textContent.replace(/\s+/gu, " ").trim(),
        columns: [...document.querySelectorAll(`#device-grid tr.names th[data-lane-id="${id}"]`)].map((th) => th.textContent.trim()),
        devices: [...document.querySelectorAll(`#device-grid tbody td[data-lane-id="${id}"][data-column-id=name]`)].map((cell) => cell.textContent.trim()).filter(Boolean),
        width: Math.round(head.getBoundingClientRect().width),
      };
    }),
  );
const nameCell = (name) => frame.locator("#device-grid tbody td[data-column-id=name]", { hasText: new RegExp(`^${name}$`) });
async function laneMenu(lane, item) {
  await frame.locator("#device-grid th.lane-head", { hasText: lane }).locator(".lane-more").click();
  await frame.getByRole("menuitem", { name: item }).click();
  await page.waitForTimeout(250);
}
async function answer(name, button) {
  const input = frame.getByRole("textbox", { name: "Name" });
  await input.fill(name);
  await frame.getByRole("button", { name: button, exact: true }).last().click();
  await page.waitForTimeout(300);
}

const first = await drawn();
check("A list from before lanes is one lane, Devices, with the six devices", first.length === 1 && first[0].devices.length === 6 && /^Devices/u.test(first[0].head), JSON.stringify(first.map((lane) => [lane.head, lane.devices.length])));

// 1. + Lane, after the last lane, asks for a name; the lane shows at once while its save is held.
await simulate({ holdSaves: true });
await frame.locator("#device-grid .lane-add button").click();
await answer("Cameras", "Add lane");
const held = await drawn();
check("Add lane shows the named lane beside the first before its save lands", held.length === 2 && /^Cameras/u.test(held[1].head) && (await doc()).lanes === undefined, JSON.stringify(held.map((lane) => lane.head)));
// A second edit while the first save is held: a device in the new lane.
await laneMenu("Cameras", "Add device");
await page.keyboard.press("Escape");
const heldDevice = await drawn();
check("A device added to the new lane shows before either save lands", heldDevice[1]?.devices.length === 1, JSON.stringify(heldDevice[1]));
await simulate({ releaseSaves: true });
await page.waitForTimeout(600);
const afterAdd = saved(await doc());
check("Both saves land: Cameras holds its one device, Devices its six", afterAdd.length === 2 && afterAdd[1].name === "Cameras" && afterAdd[1].devices.length === 1 && afterAdd[0].devices.length === 6, JSON.stringify(afterAdd));

// 2. Move two devices to the new lane from a cell's menu.
await nameCell("Camera A").click();
await nameCell("Camera B").click({ modifiers: ["Shift"] });
await nameCell("Camera B").click({ button: "right" });
await frame.getByRole("menuitem", { name: /^Move 2 devices to/u }).hover();
await frame.getByRole("menuitem", { name: "Cameras", exact: true }).click();
await page.waitForTimeout(500);
const moved = saved(await doc());
check("Move to puts both cameras at the end of Cameras", JSON.stringify(moved[1].devices.slice(-2)) === '["Camera A","Camera B"]' && moved[0].devices.length === 4, JSON.stringify(moved));
const side = await drawn();
check("The lanes draw side by side, each with its own devices", side[0].devices.length === 4 && side[1].devices.length === 3, JSON.stringify(side.map((lane) => lane.devices)));

// 2a. A device is dragged by the grip at the left edge of its name to another place in its lane: hold it, then move it down.
{
  const from = await nameCell("Core switch").boundingBox();
  const to = await nameCell("RIO 1").boundingBox();
  await page.mouse.move(from.x + 5, from.y + from.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(450);
  for (let step = 1; step <= 12; step++) await page.mouse.move(from.x + 5, from.y + from.height / 2 + ((to.y + to.height * 0.8 - from.y - from.height / 2) * step) / 12, { steps: 2 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  await page.waitForTimeout(500);
  const after = saved(await doc());
  check("Dragging Core switch by its grip puts it after RIO 1, in its own lane", JSON.stringify(after[0].devices) === '["Router","RIO 1","Core switch","Spare"]' && after[1].devices.length === 3, JSON.stringify(after.map((lane) => lane.devices)));
  check("The list draws the new order", JSON.stringify((await drawn())[0].devices) === '["Router","RIO 1","Core switch","Spare"]', JSON.stringify((await drawn())[0].devices));
  // A quick drag from a name still selects a range of cells and moves nothing.
  const start = await nameCell("Router").boundingBox();
  const end = await nameCell("Core switch").boundingBox();
  await page.mouse.move(start.x + 40, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + 40, end.y + end.height / 2, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const picked = await f.evaluate(() => document.querySelectorAll('#device-grid td[data-hubble-spreadsheet-selected="true"], #device-grid td[data-hubble-spreadsheet-active="true"]').length);
  check("A quick drag from a name selects cells and moves no device", picked === 3 && JSON.stringify(saved(await doc())[0].devices) === '["Router","RIO 1","Core switch","Spare"]', `${picked} cells selected`);
}

// 2b. Each lane ends under its own devices: its free row, then its strip, and bare sheet under that.
{
  const ends = await f.evaluate(() =>
    [...document.querySelectorAll("#device-grid thead th.lane-head")].map((head) => {
      const id = head.dataset.laneId;
      const devices = [...document.querySelectorAll(`#device-grid tbody td[data-lane-id="${id}"][data-column-id=name]:not([data-free])`)];
      const free = document.querySelector(`#device-grid tbody td[data-lane-id="${id}"][data-free=true]`);
      const foot = document.querySelector(`#device-grid tbody td.lane-under[data-lane-id="${id}"] .lane-foot`);
      return { devices: devices.length, lastBottom: Math.round(devices.at(-1).getBoundingClientRect().bottom), freeTop: Math.round(free.getBoundingClientRect().top), freeBottom: Math.round(free.getBoundingClientRect().bottom), footTop: Math.round(foot.getBoundingClientRect().top), words: foot.textContent.replace(/\s+/gu, " ").trim() };
    }),
  );
  check(
    "Each lane has a free row under its last device and its strip right under that, so a shorter lane ends higher",
    ends.length === 2 && ends.every((lane) => lane.freeTop === lane.lastBottom && lane.footTop === lane.freeBottom) && ends[1].footTop < ends[0].footTop,
    JSON.stringify(ends),
  );
  // Typing a name into a lane's free row makes a device at that lane's end; Enter goes on to the next free row.
  await frame.locator('#device-grid tbody td[data-free=true][data-column-id=name][data-lane-id]').first().click();
  await page.keyboard.type("Camera C");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(400);
  await page.keyboard.type("Camera D");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  const mine = saved(await doc()).find((lane) => lane.devices.includes("Camera C"));
  check("Typing into a lane's free row adds devices to that lane, one after another", !!mine && JSON.stringify(mine.devices.slice(-2)) === '["Camera C","Camera D"]' && mine.name === "Cameras", JSON.stringify(saved(await doc()).map((lane) => lane.devices)));
  // + Device in a lane's strip adds one there; take the three back off so the rest of the check counts as before.
  await frame.locator("#device-grid .lane-foot", { hasText: /^5 devices/u }).locator(".lane-add-device").click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  check("+ Device in a lane's strip adds a device to that lane", saved(await doc())[1].devices.length === 6, JSON.stringify(saved(await doc()).map((lane) => lane.devices.length)));
  for (const name of ["Camera C", "Camera D"]) {
    await nameCell(name).click({ button: "right" });
    await frame.getByRole("menuitem", { name: "Remove device" }).click();
    await page.waitForTimeout(300);
  }
  await frame.locator('#device-grid tbody td[data-column-id=name]:not([data-free])', { hasText: /^Device \d+$/u }).last().click({ button: "right" });
  await frame.getByRole("menuitem", { name: "Remove device" }).click();
  await page.waitForTimeout(400);
  check("Back to three devices in Cameras", saved(await doc())[1].devices.length === 3, JSON.stringify(saved(await doc()).map((lane) => lane.devices)));
  // The Columns list has a section for each lane, with Show and When collapsed.
  await frame.locator("#columns button").first().click();
  await page.waitForTimeout(300);
  const columnsText = await page.evaluate(() => document.body.innerText).catch(() => "");
  const inFrame = await f.evaluate(() => document.body.innerText);
  check("The Columns list has When collapsed, and a section for each lane", /when collapsed/iu.test(inFrame + columnsText) && /Cameras/u.test(inFrame) && !/Every lane/u.test(inFrame), (inFrame.match(/when collapsed/iu) ?? ["no When collapsed"])[0]);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
}

// 3. Rename a lane from its own menu.
await laneMenu("Devices", "Rename lane…");
await answer("Network", "Rename");
check("Rename lane changes its name", saved(await doc())[0].name === "Network" && /^Network/u.test((await drawn())[0].head), JSON.stringify((await drawn()).map((lane) => lane.head)));

// 4. Hubble's collapse box folds a lane to Device and the columns it keeps (Status).
const before = await drawn();
await frame.locator("#device-grid th.lane-head", { hasText: "Network" }).getByRole("button", { name: /collapse/iu }).first().click();
await page.waitForTimeout(600);
const folded = await drawn();
check("Collapsing a lane keeps Device and Status", JSON.stringify(folded[0].columns) === '["Device","Status"]' && folded[0].width < before[0].width, JSON.stringify(folded[0]));
check("The collapse is saved with the lane", saved(await doc())[0].collapsed === true);
check("The other lane keeps every column", folded[1].columns.length === before[1].columns.length, JSON.stringify(folded[1].columns));
await page.screenshot({ path: `${shots}/lanes-collapsed.png` });

// 5. Match all lanes copies the columns one lane keeps to the others.
const kept = (await doc()).lanes;
check("A new lane keeps what the first kept", JSON.stringify(kept.map((lane) => lane.kept ?? ["status"])) === '[["status"],["status"]]', JSON.stringify(kept));

// 6. Undo puts the collapse back.
await nameCell("Camera A").click();
await page.keyboard.press("Meta+z");
await page.waitForTimeout(500);
check("Undo opens the lane again", saved(await doc())[0].collapsed === false && (await drawn())[0].columns.length === before[0].columns.length, JSON.stringify((await drawn())[0].columns));

// 3b. A double-click on a lane's name types a new one in place; Escape leaves it.
{
  const head = frame.locator("#device-grid th.lane-head", { hasText: "Network" });
  await head.locator(".hubble-spreadsheet-lane-name").dblclick();
  const field = frame.locator("#device-grid input.lane-rename");
  await field.fill("Switches");
  await field.press("Enter");
  await page.waitForTimeout(300);
  check("A double-click on a lane's name renames it", saved(await doc())[0].name === "Switches" && /^Switches/u.test((await drawn())[0].head) && (await field.count()) === 0, JSON.stringify((await drawn()).map((lane) => lane.head)));
  const again = frame.locator("#device-grid th.lane-head", { hasText: "Switches" }).locator(".hubble-spreadsheet-lane-name");
  await again.dblclick();
  await field.fill("Nope");
  await field.press("Escape");
  await page.waitForTimeout(200);
  check("Escape leaves the lane's name alone", saved(await doc())[0].name === "Switches" && (await field.count()) === 0);
  await again.dblclick();
  await field.fill("Network");
  await field.press("Enter");
  await page.waitForTimeout(300);
}

// 7. A failed save rolls a rename back.
await simulate({ failNextSave: true });
await laneMenu("Cameras", "Rename lane…");
await answer("Broken", "Rename");
await page.waitForTimeout(600);
check("A rename whose save fails goes back", saved(await doc())[1].name === "Cameras" && /^Cameras/u.test((await drawn())[1].head), JSON.stringify((await drawn()).map((lane) => lane.head)));

// 7a. Every lane's own menu button is inside the window, however wide its lane.
const buttons = await f.evaluate(() => [...document.querySelectorAll("#device-grid .lane-more")].map((button) => Math.round(button.getBoundingClientRect().right)));
check("Each lane's menu button is inside the window", buttons.length === 2 && buttons.every((right) => right > 0 && right <= 1500), JSON.stringify(buttons));

// 7b. When collapsed, keep, in a lane's own menu, sets the columns that lane keeps; Match all lanes copies them.
await frame.locator("#device-grid th.lane-head", { hasText: "Network" }).locator(".lane-more").click();
await frame.getByRole("menuitem", { name: "When collapsed, keep" }).hover();
await page.waitForTimeout(400);
// The keyboard, so the pointer never crosses the menu's other rows on its way: Right opens the list, Enter ticks its first column.
await page.keyboard.press("ArrowRight");
await page.waitForTimeout(200);
await page.keyboard.press("Enter");
await page.waitForTimeout(400);
const keptNow = saved(await doc());
const added = keptNow[0].kept.filter((id) => id !== "status");
check("When collapsed, keep adds a column to what Network keeps, and to no other lane", added.length === 1 && JSON.stringify(keptNow[1].kept) === '["status"]', JSON.stringify(keptNow.map((lane) => lane.kept)));
await laneMenu("Network", "Match all lanes");
const matched = saved(await doc());
check("Match all lanes gives Cameras the same kept columns", JSON.stringify(matched[1].kept) === JSON.stringify(keptNow[0].kept), JSON.stringify(matched.map((lane) => lane.kept)));
await frame.locator("#device-grid th.lane-head", { hasText: "Cameras" }).getByRole("button", { name: /collapse/iu }).first().click();
await page.waitForTimeout(600);
const keptColumns = (await drawn())[1].columns;
check("Collapsed, Cameras shows Device, Status and the column added", keptColumns.length === 3 && keptColumns[0] === "Device" && keptColumns.includes("Status"), JSON.stringify(keptColumns));
await page.screenshot({ path: `${shots}/lanes-matched.png` });

// The one fold button reads Collapse all while any lane is open and Expand all once all are collapsed.
const foldButton = frame.locator("#fold-lanes");
async function foldTo(label) {
  for (let i = 0; i < 2 && (await foldButton.innerText()).trim() !== label; i += 1) await foldButton.click().then(() => page.waitForTimeout(400));
  await foldButton.click();
}
// 7b2. Expand all and Collapse all, in the toolbar, open and fold every lane of the sheet as one step.
await foldTo("Expand all");
await page.waitForTimeout(600);
check("Expand all opens every lane", saved(await doc()).every((lane) => !lane.collapsed) && (await foldButton.innerText()).trim() === "Collapse all", JSON.stringify(saved(await doc()).map((lane) => lane.collapsed)));
await foldButton.click();
await page.waitForTimeout(600);
check("Collapse all folds every lane", saved(await doc()).every((lane) => lane.collapsed) && (await drawn()).every((lane) => JSON.stringify(lane.columns) === JSON.stringify(keptColumns)) && (await foldButton.innerText()).trim() === "Expand all", JSON.stringify((await drawn()).map((lane) => lane.columns)));
await nameCell("Camera A").click();
await page.keyboard.press("Meta+z");
await page.waitForTimeout(500);
check("One Undo opens them all again", saved(await doc()).every((lane) => !lane.collapsed), JSON.stringify(saved(await doc()).map((lane) => lane.collapsed)));
await frame.locator("#device-grid th.lane-head", { hasText: "Cameras" }).getByRole("button", { name: /collapse/iu }).first().click();
await page.waitForTimeout(600);

// 7b3. A column hidden in one lane only, then Match lanes, beside the Columns button, gives every lane that lane's columns.
await foldTo("Expand all");
await page.waitForTimeout(500);
await frame.locator('#device-grid tr.names th[data-column-id=worst]').first().click({ button: "right" });
await frame.getByRole("menuitem", { name: "Hide column" }).click();
await page.waitForTimeout(500);
const oneHidden = (await drawn()).map((lane) => lane.columns.includes("Worst"));
check("Hide column hides it in that lane alone", JSON.stringify(oneHidden) === "[false,true]", JSON.stringify(oneHidden));
await nameCell("Core switch").click();
// On a Hubble that shows a page's own commands in the Columns list, Match lanes is there; on an older one it is the button beside Columns.
const matchInMenu = await frame.locator("#match-lanes").isHidden();
let matchDimmed;
if (matchInMenu) {
  await frame.locator("#columns button").first().click();
  const inMenu = frame.locator(".workbook-column-action", { hasText: "Match lanes" });
  await inMenu.click();
  await page.waitForTimeout(500);
  matchDimmed = (await inMenu.getAttribute("data-disabled")) !== null || (await inMenu.getAttribute("aria-disabled")) === "true";
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
} else {
  await frame.locator("#match-lanes").click();
  await page.waitForTimeout(500);
  matchDimmed = await frame.locator("#match-lanes").isDisabled();
}
const afterMatch = (await drawn()).map((lane) => lane.columns.join(","));
check("Match lanes gives every lane the columns of the lane worked in, and is then dimmed", afterMatch[0] === afterMatch[1] && !afterMatch[0].includes("Worst") && matchDimmed, JSON.stringify(afterMatch));
await nameCell("Core switch").click();
await page.keyboard.press("Meta+z");
await page.keyboard.press("Meta+z");
await page.waitForTimeout(500);
check("Two Undos bring Worst back in both lanes", (await drawn()).every((lane) => lane.columns.includes("Worst")), JSON.stringify((await drawn()).map((lane) => lane.columns.includes("Worst"))));
await frame.locator("#device-grid th.lane-head", { hasText: "Cameras" }).getByRole("button", { name: /collapse/iu }).first().click();
await page.waitForTimeout(600);

// 7c. The Devices box counts the lane last worked in, and says which.
await nameCell("Camera A").click();
const target = (await frame.locator("#pane-target").textContent()).trim();
const counted = await frame.locator("#device-count").inputValue();
check("The Devices box counts the lane worked in and names it", target === "in Cameras" && counted === "3", `${target} / ${counted}`);
await frame.locator("#device-count").fill("5");
await page.keyboard.press("Enter");
await page.waitForTimeout(500);
const grown = saved(await doc());
check("Setting it to 5 adds two devices to Cameras alone", grown[1].devices.length === 5 && grown[0].devices.length === 4, JSON.stringify(grown.map((lane) => lane.devices.length)));

// 7d. A lane is dragged by its name to another place: hold it, then move it sideways.
{
  const from = await frame.locator("#device-grid th.lane-head", { hasText: "Cameras" }).boundingBox();
  const to = await frame.locator("#device-grid th.lane-head", { hasText: "Network" }).boundingBox();
  await page.mouse.move(from.x + 70, from.y + from.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(450);
  for (let step = 1; step <= 12; step++) await page.mouse.move(from.x + 70 + ((to.x + 20 - from.x - 70) * step) / 12, from.y + from.height / 2, { steps: 2 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  await page.waitForTimeout(500);
  const order = saved(await doc()).map((lane) => lane.name);
  const shown = (await drawn()).map((lane) => lane.head.replace(/[^A-Za-z].*$/u, ""));
  check("Dragging Cameras by its name puts it before Network", JSON.stringify(order) === '["Cameras","Network"]' && JSON.stringify(shown) === '["Cameras","Network"]', `${JSON.stringify(order)} drawn ${JSON.stringify(shown)}`);
  const kept = saved(await doc());
  check("The drag moves no device between lanes", kept[0].devices.length === 5 && kept[1].devices.length === 4, JSON.stringify(kept.map((lane) => lane.devices.length)));
  await laneMenu("Cameras", "Move lane right");
  check("Move lane right puts it back", JSON.stringify(saved(await doc()).map((lane) => lane.name)) === '["Network","Cameras"]');
}

// 8. Remove a lane with filled-in devices asks first, then takes its devices with it.
await laneMenu("Cameras", "Remove lane");
await frame.getByRole("button", { name: "Remove lane", exact: true }).last().click();
await page.waitForTimeout(500);
const removed = saved(await doc());
check("Remove lane takes the lane and its devices", removed.length === 1 && removed[0].devices.length === 4 && (await doc()).devices.length === 4, JSON.stringify(removed));
await page.screenshot({ path: `${shots}/lanes-end.png` });

check("No console errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length} of ${results.length} passed`);
process.exit(failed.length ? 1 : 0);
