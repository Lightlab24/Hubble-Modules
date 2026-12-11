import { test, expect, type APIRequestContext, type FrameLocator, type Page } from "@playwright/test";

// Dec 2, 2026: "i cant edit the IP on the router for specific TSL setups, i need to be able to edit
// the custom IP on there", then "i need to be able to setup and edit multiple things". The Setup
// tab lists every TSL device on the switcher, each changed in place, and sends them together. Real
// clicks and key presses on the built page, against the real backend in tools/preview.ts and its
// pretend Ross switcher. Nothing here reaches a real switcher.

const inspect = async (request: APIRequestContext) => (await request.get("/__inspect")).json();
const simulate = async (request: APIRequestContext, value: Record<string, unknown>) => {
  expect((await request.post("/__simulate", { data: value })).ok()).toBe(true);
};
type FakeDevice = { name: string; ip: string; port: number; enabled: boolean; transport: number };
const devices = async (request: APIRequestContext) => (await inspect(request)).switcher.devices as FakeDevice[];

async function setup(page: Page, request: APIRequestContext): Promise<FrameLocator> {
  expect((await request.post("/__reset", { data: {} })).ok()).toBe(true);
  await page.goto("/");
  const f = page.frameLocator("iframe");
  await expect(f.locator("#loading")).toBeHidden({ timeout: 15_000 });
  await f.locator("#tabs").getByRole("radio", { name: "Setup" }).click();
  return f;
}
const row = (f: FrameLocator, key: string) => f.locator(`#device-grid tbody tr[data-key="${key}"]`);
const box = (f: FrameLocator, key: string, label: string) => row(f, key).getByLabel(label, { exact: true });
const state = (f: FrameLocator, key: string) => row(f, key).locator("td.state");
/** Real key presses into a device's box, then Enter. */
async function type(f: FrameLocator, page: Page, key: string, label: string, text: string) {
  const input = box(f, key, label);
  await input.click();
  await input.press("ControlOrMeta+a");
  await page.keyboard.type(text);
  await input.press("Enter");
}
/** Where each part of the Setup tab sits, to check that nothing moves. */
const places = (f: FrameLocator) =>
  f.locator("#setup-view").evaluate(() =>
    ["#link", ".device-scroll", "#device-title", "#offset", "#brightness", "#screen", "#link-note", "#send", "#undo", "#delete", "#device-state"].map((selector) => {
      const box = document.querySelector(selector)!.getBoundingClientRect();
      return [selector, Math.round(box.left), Math.round(box.top), Math.round(box.width), Math.round(box.height)];
    }),
  );
/** Answers the page's own question with the button named. */
async function answer(f: FrameLocator, name: string) {
  const button = f.getByRole("button", { name, exact: true }).last();
  await expect(button).toBeVisible();
  await button.click();
}

test("every TSL device is listed and changed in place, and Send to takes any address", async ({ page, request }) => {
  const f = await setup(page, request);
  const before = await places(f);
  await f.locator("#read").click();
  await expect(f.locator("#device-grid tbody tr")).toHaveCount(3);
  await expect(box(f, "CP", "Send to")).toHaveValue("192.168.1.204");
  await expect(box(f, "RTR TALL", "Transport")).toHaveValue("udp");
  await expect(box(f, "ADAM", "Port")).toHaveValue("5727");
  expect(await places(f)).toEqual(before);

  // Picking a device shows its other settings below, and moves nothing.
  await row(f, "RTR TALL").locator("td.num").click();
  await expect(f.locator("#switcher-sub")).toContainText("RTR TALL");
  await expect(f.locator("#delete")).toHaveText("Delete RTR TALL");
  expect(await places(f)).toEqual(before);

  // Any IPv4 address: typing one that isn't this computer says what it means before it is entered.
  const ip = box(f, "RTR TALL", "Send to");
  await ip.click();
  await ip.press("ControlOrMeta+a");
  await page.keyboard.type("10.20.50.51");
  await expect(f.locator("#link-note")).toHaveText("RTR TALL will send to 10.20.50.51, which isn't this computer: its tally won't reach Hubble");
  await ip.press("Enter");
  await expect(state(f, "RTR TALL")).toHaveText("Not sent");
  await expect(ip.locator("xpath=..")).toHaveAttribute("data-changed", "true");
  // Something that isn't an address turns red, keeps what was typed and saves nothing.
  await type(f, page, "CP", "Send to", "10.20.50");
  await expect(box(f, "CP", "Send to")).toHaveAttribute("aria-invalid", "true");
  await expect(box(f, "CP", "Send to")).toHaveValue("10.20.50");
  await expect(state(f, "CP")).toHaveText("—");
  await type(f, page, "CP", "Send to", "192.168.1.204");
  await expect(box(f, "CP", "Send to")).toHaveAttribute("aria-invalid", "false");

  // A second device, another setting.
  await type(f, page, "CP", "Port", "7790");
  await box(f, "CP", "Enabled").selectOption("true");
  await expect(state(f, "CP")).toHaveText("Not sent");
  await expect(f.locator("#send")).toHaveText("Send 2 devices to switcher");
  await expect(f.locator("#device-state-text")).toHaveText("2 devices have changes not sent");
  expect(await places(f)).toEqual(before);
  // Saved with the workspace, device by device, before anything is sent.
  await expect.poll(async () => (await inspect(request)).document.edits).toEqual({
    "RTR TALL": { ip: "10.20.50.51" },
    CP: { port: 7790, enabled: true },
  });
  expect((await devices(request)).map((device) => device.ip)).toEqual(["192.168.1.204", "10.20.100.236", "10.20.50.50"]);

  // Send both. The switcher doesn't keep CP's change: only CP stays unsent, RTR TALL goes.
  await simulate(request, { switcher: { dropSaveFor: "CP" } });
  await f.locator("#send").click();
  await expect(state(f, "CP")).toHaveText(/^Failed · The switcher didn't keep the change/, { timeout: 30_000 });
  await expect(state(f, "RTR TALL")).toHaveText(/Sent|—/);
  expect((await devices(request)).map((device) => [device.name, device.ip, device.port])).toEqual([
    ["CP", "192.168.1.204", 7788],
    ["ADAM", "10.20.100.236", 5727],
    ["RTR TALL", "10.20.50.51", 4490],
  ]);
  await expect(f.locator("#send")).toHaveText("Send 1 device to switcher");
  await expect.poll(async () => (await inspect(request)).document.edits).toEqual({ CP: { port: 7790, enabled: true } });
  expect(await places(f)).toEqual(before);

  // Undo changes puts CP back to what the switcher has at once, and its toast offers the changes back.
  const undone = f.locator(".hubble-toast").filter({ hasText: "Undid the changes to CP" });
  await f.locator("#undo").click();
  await expect(box(f, "CP", "Port")).toHaveValue("7788");
  await expect(box(f, "CP", "Enabled")).toHaveValue("false");
  await expect(f.locator("#send")).toBeDisabled();
  await expect(f.locator("#send")).toHaveAttribute("title", "No changes to send");
  await expect.poll(async () => (await inspect(request)).document.edits).toEqual({});
  await undone.locator(".hubble-toast-undo").click();
  await expect(box(f, "CP", "Port")).toHaveValue("7790");
  await expect(f.locator("#send")).toHaveText("Send 1 device to switcher");
  await expect.poll(async () => (await inspect(request)).document.edits).toEqual({ CP: { port: 7790, enabled: true } });
  await f.locator("#undo").click();
  await expect(box(f, "CP", "Port")).toHaveValue("7788");
  await expect.poll(async () => (await inspect(request)).document.edits).toEqual({});

  // A device added here and deleted before it is sent goes at once, and comes back from the toast as typed.
  await f.locator("#new-device").click();
  await type(f, page, "HUBBLE", "Name", "SPARE");
  await expect(f.locator("#delete")).toHaveText("Delete SPARE");
  await f.locator("#delete").click();
  await expect(box(f, "HUBBLE", "Name")).toHaveCount(0);
  await f.locator(".hubble-toast").filter({ hasText: "Deleted SPARE" }).locator(".hubble-toast-undo").click();
  await expect(box(f, "HUBBLE", "Name")).toHaveValue("SPARE");
  await expect(state(f, "HUBBLE")).toHaveText("New · not sent");
  await f.locator("#delete").click();
  await expect(box(f, "HUBBLE", "Name")).toHaveCount(0);
  await expect.poll(async () => (await inspect(request)).document.edits).toEqual({});

  // A new device, sent; then deleted from the switcher.
  await simulate(request, { switcher: { dropSaveFor: "" } });
  await f.locator("#new-device").click();
  await expect(row(f, "HUBBLE")).toHaveAttribute("data-added", "true");
  await expect(state(f, "HUBBLE")).toHaveText("New · not sent");
  await expect(box(f, "HUBBLE", "Send to")).toHaveValue("127.0.0.1");
  await type(f, page, "HUBBLE", "Name", "CAMS");
  await f.locator("#send").click();
  await expect(row(f, "CAMS")).toHaveCount(1, { timeout: 30_000 });
  await expect(row(f, "CAMS").locator("td.num")).toHaveText("3");
  expect((await devices(request)).map((device) => device.name)).toEqual(["CP", "ADAM", "RTR TALL", "CAMS"]);
  await expect(state(f, "CAMS")).toHaveText(/Sent|Feeds Hubble/);
  await expect(f.locator("#delete")).toHaveText("Delete CAMS");
  await f.locator("#delete").click();
  await answer(f, "Delete from switcher");
  await expect(row(f, "CAMS")).toHaveCount(0, { timeout: 30_000 });
  expect((await devices(request)).map((device) => device.name)).toEqual(["CP", "ADAM", "RTR TALL"]);
  expect(await places(f)).toEqual(before);
  await expect(f.locator('.hubble-toast[data-kind="failure"]')).toHaveCount(1);
});

test("a device's other settings are changed below the table and marked until sent", async ({ page, request }) => {
  const f = await setup(page, request);
  await f.locator("#read").click();
  await expect(f.locator("#device-grid tbody tr")).toHaveCount(3);
  await row(f, "ADAM").locator("td.num").click();
  // TSL 3.1 has no Screen, Address offset, Brightness or TSL header.
  await expect(f.locator("#link-note")).toHaveText("ADAM sends to 10.20.100.236, which isn't this computer");
  await expect(f.locator("#offset")).toBeDisabled();
  await box(f, "ADAM", "TSL version").selectOption("5.0");
  await expect(f.locator("#offset")).toBeEnabled();
  await f.locator("#offset").selectOption("20000");
  await f.locator("#center [role=switch]").click();
  await expect(f.locator("#center [role=switch]")).toHaveAttribute("aria-checked", "true");
  await expect(f.locator("#offset").locator("xpath=..")).toHaveAttribute("data-changed", "true");
  await expect(state(f, "ADAM")).toHaveText("Not sent");
  await f.locator("#send").click();
  await expect(state(f, "ADAM")).toHaveText(/Sent|—/, { timeout: 30_000 });
  const adam = (await inspect(request)).switcher.devices[1];
  expect(adam).toMatchObject({ name: "ADAM", center: 1, offsetKey: 2 });
  await expect(f.locator("#offset").locator("xpath=..")).toHaveAttribute("data-changed", "false");
  await expect(f.locator('.hubble-toast[data-kind="failure"]')).toHaveCount(0);
});

test("Send to offers where the device sends now and this computer, by click or by arrow keys", async ({ page, request }) => {
  const f = await setup(page, request);
  await f.locator("#read").click();
  await expect(f.locator("#device-grid tbody tr")).toHaveCount(3);
  const before = await places(f);
  const ip = box(f, "CP", "Send to");
  await ip.click();
  const list = f.locator("#send-to-suggest");
  await expect(list).toBeVisible();
  await expect(list.getByRole("option").first()).toContainText("192.168.1.204");
  await expect(list.getByRole("option").first()).toContainText("sends there now");
  await expect(list.getByRole("option", { name: /127\.0\.0\.1/ })).toContainText("this computer");
  // Opening it covers the page and moves nothing.
  expect(await places(f)).toEqual(before);
  // Arrow down to this computer, Enter takes it.
  const options = await list.getByRole("option").allTextContents();
  const index = options.findIndex((text) => text.startsWith("127.0.0.1"));
  for (let step = 0; step <= index; step++) await ip.press("ArrowDown");
  await ip.press("Enter");
  await expect(list).toBeHidden();
  await expect(ip).toHaveValue("127.0.0.1");
  await expect(state(f, "CP")).toHaveText("Not sent");
  // A click on a choice takes it too: back to where it sends now, which is no change.
  await ip.click();
  await list.getByRole("option", { name: /192\.168\.1\.204/ }).click();
  await expect(ip).toHaveValue("192.168.1.204");
  await expect(state(f, "CP")).toHaveText("—");
  await expect.poll(async () => (await inspect(request)).document.edits).toEqual({});
});
