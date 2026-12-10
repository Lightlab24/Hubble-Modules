import net from "node:net";
import { test, expect, type APIRequestContext, type FrameLocator, type Page } from "@playwright/test";

// The Routing tab as Hubble draws it: one lane of four joined groups, cell states and pill
// buttons. Real clicks and key presses go to the built page in the same sandboxed frame Hubble
// gives it, against the real backend in tools/preview.ts with its pretend router. Nothing here
// reaches a real switcher or router.
//
// The shared controls and stylesheet come from TSL_RENDERER_ASSETS. With a Hubble that draws
// lanes the first check runs; with an earlier one, the check that the page keeps its own look.

const listenPort = Number(process.env.TSL_UI_LISTEN_PORT || 45728);
/** Whether the shared grid controls served here draw lanes. */
const drawsLanes = async (request: APIRequestContext) =>
  (await (await request.get("/api/module-controls/spreadsheet-v1.js")).text()).includes("lanesSupported");

async function open(page: Page, request: APIRequestContext): Promise<FrameLocator> {
  expect((await request.post("/__reset", { data: {} })).ok()).toBe(true);
  await page.goto("/");
  const f = page.frameLocator("iframe");
  await expect(f.locator("#loading")).toBeHidden({ timeout: 15_000 });
  await f.locator("#tabs").getByRole("radio", { name: "Routing" }).click();
  await expect(f.locator("#routing-grid")).toBeVisible();
  return f;
}
const cell = (f: FrameLocator, row: string, column: string) =>
  f.locator(`#routing-grid td[data-hubble-row="${row}"][data-hubble-column="${column}"]`);
/**
 * A tally sender on this computer, as a switcher is to the preview's listener: TSL 3.1 over TCP,
 * where flag 2 is program. The link stays open, because a sender that closes takes its tally with it.
 */
async function tallySender() {
  const socket = net.connect(listenPort, "127.0.0.1");
  await new Promise<void>((resolve, reject) => socket.once("connect", resolve).once("error", reject));
  return {
    send(lamps: Record<number, number>) {
      for (const [address, flags] of Object.entries(lamps)) {
        const packet = Buffer.alloc(18, 0x20);
        packet[0] = 0x80 + Number(address);
        packet[1] = flags | 0x30;
        socket.write(packet);
      }
    },
    close: () => socket.destroy(),
  };
}

test("where Hubble draws them, the sheet is one lane of four groups with cell states and pill buttons", async ({ page, request }) => {
  test.skip(!(await drawsLanes(request)), "This Hubble draws no lanes");
  const f = await open(page, request);
  const grid = f.locator("#routing-grid");

  // One lane: a header over each group, the first starts it and the others join it with a divider.
  await expect(grid).toHaveAttribute("data-hubble-lanes", "");
  await expect(grid.locator("thead .lane-head")).toHaveText(["Camera", "Route when on air", "Lamp", "Result"]);
  await expect(grid.locator("thead .lane-head").first()).toHaveAttribute("data-hubble-lane", "start top");
  await expect(grid.locator('thead .lane-head[data-hubble-lane~="divider"]')).toHaveCount(3);
  await expect(grid.locator("[data-hubble-lane-gap]")).toHaveCount(0);
  await expect(grid.locator("tbody td:not([data-hubble-lane])")).toHaveCount(0);

  // The strip under the first group counts the cameras, and the ones switched off.
  const strip = grid.locator("tfoot .lane-foot").first();
  await expect(strip).toHaveText("4 cameras");
  await cell(f, "camera-4", "enabled").click();
  await page.keyboard.press("Space");
  await expect(strip).toHaveText(/4 cameras\s*1 disabled/u);

  // What the module reports is read-only, and Router shows is a dot and its words where it is a state.
  await expect(cell(f, "camera-1", "confirm")).toHaveAttribute("data-hubble-cell-status", "attention");
  await expect(cell(f, "camera-1", "confirm")).toHaveText("On output 2 · not on air");
  await expect(cell(f, "camera-2", "confirm")).not.toHaveAttribute("data-hubble-cell-status");
  await expect(cell(f, "camera-2", "status")).toHaveAttribute("data-hubble-cell-read-only", "true");

  // The camera on air wears the tally red in its Tally cell; the row keeps the lane's colour.
  const tally = await tallySender();
  tally.send({ 1: 0, 2: 2, 3: 0, 4: 0 });
  await expect(cell(f, "camera-2", "program").locator(".on-air")).toHaveText("ON AIR");
  await expect(cell(f, "camera-1", "program").locator(".on-air")).toHaveCount(0);
  // Following, the next camera on air is routed, and the router showing it is a green dot without the tick.
  await f.locator("#follow").getByRole("switch").click();
  tally.send({ 2: 0, 3: 2 });
  await expect(cell(f, "camera-3", "confirm")).toHaveText("Routed · source 23");
  await expect(cell(f, "camera-3", "confirm")).toHaveAttribute("data-hubble-cell-status", "healthy");
  await expect(cell(f, "camera-2", "program")).toHaveText("Off");

  // A camera with no router needs attention, and says why.
  await cell(f, "camera-2", "router").click();
  await page.keyboard.press("Delete");
  await expect(cell(f, "camera-2", "router")).toHaveText("Choose a router");
  await expect(cell(f, "camera-2", "router")).toHaveAttribute("data-hubble-cell-attention", "true");
  await expect(cell(f, "camera-2", "router")).toHaveAttribute("title", /No router chosen/u);

  // Add camera is one of Hubble's pills, beside Follow, and the strip counts the new camera.
  const add = f.locator("#add-camera");
  await expect(add).toHaveAttribute("data-hubble-button", "other");
  await expect(add).toHaveCSS("border-top-left-radius", "13px");
  await add.click();
  await expect(strip).toHaveText(/5 cameras\s*1 disabled/u);
  await expect(f.locator("html")).not.toHaveClass(/own-buttons|own-states/u);
  tally.close();
});

test("on a Hubble that draws none of it the sheet, its states and the buttons are the page's own", async ({ page, request }) => {
  test.skip(await drawsLanes(request), "This Hubble draws lanes");
  const f = await open(page, request);
  const grid = f.locator("#routing-grid");

  await expect(f.locator("html")).toHaveClass(/own-buttons/u);
  await expect(f.locator("html")).toHaveClass(/own-states/u);
  await expect(grid).not.toHaveAttribute("data-hubble-lanes");
  await expect(grid.locator("thead tr")).toHaveCount(1);
  await expect(grid.locator("thead th")).toHaveCount(13);
  await expect(grid.locator("tfoot")).toHaveCount(0);
  await expect(grid.locator("[data-hubble-lane]")).toHaveCount(0);
  // The camera on air has the red row, and a refused value is dropped with the reason in a toast.
  const tally = await tallySender();
  tally.send({ 1: 0, 2: 2, 3: 0, 4: 0 });
  await expect(grid.locator('tr[data-air="true"]')).toHaveCount(1);
  await expect(cell(f, "camera-2", "program")).toHaveText("ON AIR");
  await expect(cell(f, "camera-2", "program").locator(".on-air")).toHaveCount(0);
  await expect(cell(f, "camera-2", "program")).toHaveCSS("background-color", "rgb(96, 42, 42)");
  await cell(f, "camera-2", "address").click();
  await page.keyboard.type("abc");
  await page.keyboard.press("Enter");
  await expect(f.locator('.hubble-toast[data-kind="failure"]').last()).toContainText("Address is a whole number");
  await expect(cell(f, "camera-2", "address")).toHaveText("2");
  tally.close();
});
