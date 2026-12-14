import { test, expect, type APIRequestContext, type FrameLocator, type Page } from "@playwright/test";

// Delete and Backspace on the Routing tab, with real keys against the real backend in
// tools/preview.ts. Delete leaves a cell blank, and a blank is saved like any other edit: nothing
// is refused, nothing fails and no toast is raised. A camera cannot work without its address,
// screen, on-air lamp, output, source and level, so one of those left blank is drawn not valid,
// with what the blank costs under the pointer and on the status line, and the camera's Routing
// status says what it waits for. A name left blank is plain blank. A value typed wrong is still
// refused, in words that name the field. Nothing reaches a real router.

interface Copy {
  readonly page: Page;
  readonly f: FrameLocator;
}
interface Row {
  readonly id: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly screen: number | null;
  readonly address: number | null;
  readonly indicator: string | null;
  readonly router: string;
  readonly destination: number | null;
  readonly source: number | null;
  readonly level: number | null;
}
const UNDO = "ControlOrMeta+z";
const REDO = "ControlOrMeta+Shift+z";
const NUMBERS = ["address", "destination", "source", "level", "screen"] as const;
const simulate = async (request: APIRequestContext, value: Record<string, unknown>) => {
  expect((await request.post("/__simulate", { data: value })).ok()).toBe(true);
};
const savedRows = async (request: APIRequestContext) => (await (await request.get("/__inspect")).json()).routing.rows as Row[];
const savedRow = async (request: APIRequestContext, id: string) => (await savedRows(request)).find((row) => row.id === id)!;

/** Opens the Routing tab on four cameras, the second with no value at its default. */
async function open(page: Page, request: APIRequestContext): Promise<Copy> {
  expect((await request.post("/__reset", { data: {} })).ok()).toBe(true);
  const rows = await savedRows(request);
  await simulate(request, {
    routingRows: rows.map((row) =>
      row.id === "camera-2" ? { ...row, address: 12, destination: 7, source: 22, level: 3, screen: 5, indicator: "flag2" } : row,
    ),
  });
  await page.goto("/");
  const f = page.frameLocator("iframe");
  await expect(f.locator("#loading")).toBeHidden({ timeout: 15_000 });
  const routing = f.locator("#tabs").getByRole("tab", { name: "Routing" });
  await routing.click();
  await expect(routing).toHaveAttribute("aria-selected", "true");
  await expect(cell({ page, f }, "camera-2", "indicator")).toHaveText("Tally 2");
  return { page, f };
}
const cell = (copy: Copy, row: string, column: string) =>
  copy.f.locator(`#routing-grid td[data-hubble-row="${row}"][data-hubble-column="${column}"]`);
const toasts = (copy: Copy) => copy.f.locator('[data-hubble-toast="card"]');
const statusLine = (copy: Copy) => copy.f.locator("#status-line");
const INVALID = "data-hubble-cell-invalid";
const REASON = "data-hubble-cell-reason";
async function typeCell(copy: Copy, row: string, column: string, text: string) {
  await cell(copy, row, column).click();
  await copy.page.keyboard.type(text);
  await copy.page.keyboard.press("Enter");
  await expect(copy.f.locator("input.hubble-spreadsheet-cell-editor")).toBeHidden();
}
/** Nothing is marked and nothing failed: no cell is drawn not valid, no toast shows and the status line is plain. */
async function nothingSaid(copy: Copy) {
  await expect(copy.f.locator(`#routing-grid td[${INVALID}]`)).toHaveCount(0);
  await expect(toasts(copy)).toHaveCount(0);
  await expect(statusLine(copy)).not.toHaveAttribute("data-tone", "failure");
}
/** What a blank costs, as the cell and the status line say it. */
const WHY = {
  address: "Address is not set, so this camera never goes on air",
  screen: "Screen is not set, so this camera never goes on air",
  indicator: "On-air lamp is not picked, so this camera never goes on air",
  destination: "Output is not set, so this camera is not routed",
  source: "Source is not set, so this camera is not routed",
  level: "Level is not set, so this camera is not routed",
} as const;
/** A cell left blank that its camera cannot work without: blank, drawn not valid with the reason, and no toast. */
async function blankAndMarked(copy: Copy, row: string, column: keyof typeof WHY) {
  await expect(cell(copy, row, column)).toHaveText("");
  await expect(cell(copy, row, column)).toHaveAttribute(INVALID, "true");
  await expect(cell(copy, row, column)).toHaveAttribute(REASON, WHY[column]);
  await expect(toasts(copy)).toHaveCount(0);
}

test("Delete leaves a cell blank at once, saves it, and marks one the camera cannot work without", async ({ page, request }) => {
  const copy = await open(page, request);

  // The lamp, with its save held: blank at once, drawn not valid, and said on the status line.
  await simulate(request, { holdSaves: true });
  await cell(copy, "camera-2", "indicator").click();
  await page.keyboard.press("Delete");
  await blankAndMarked(copy, "camera-2", "indicator");
  await expect(statusLine(copy)).toContainText(WHY.indicator);
  expect((await savedRow(request, "camera-2")).indicator).toBe("flag2");
  // A second edit before that save is released: Backspace on the output.
  await cell(copy, "camera-2", "destination").click();
  await page.keyboard.press("Backspace");
  await blankAndMarked(copy, "camera-2", "destination");
  await expect(statusLine(copy)).toContainText(WHY.destination);
  await simulate(request, { releaseSaves: true });
  // Saved as blank, never as a number, and the camera says what it waits for.
  await expect.poll(() => savedRow(request, "camera-2")).toMatchObject({ indicator: null, destination: null, source: 22, address: 12 });
  await expect(cell(copy, "camera-2", "status")).toHaveText("Not set up · no On-air lamp or Output");
  await expect(toasts(copy)).toHaveCount(0);
  // The other cameras are as they were.
  await expect(copy.f.locator(`#routing-grid td[${INVALID}]`)).toHaveCount(2);

  // Every other number.
  for (const column of ["address", "source", "level", "screen"] as const) {
    await cell(copy, "camera-2", column).click();
    await page.keyboard.press("Delete");
    await blankAndMarked(copy, "camera-2", column);
  }
  await expect.poll(() => savedRow(request, "camera-2")).toMatchObject({ address: null, destination: null, source: null, level: null, screen: null, indicator: null });

  // Undo, newest first, then Redo.
  await page.keyboard.press(UNDO);
  await expect(cell(copy, "camera-2", "screen")).toHaveText("5");
  await expect(cell(copy, "camera-2", "screen")).not.toHaveAttribute(INVALID);
  await page.keyboard.press(UNDO);
  await expect(cell(copy, "camera-2", "level")).toHaveText("3");
  await page.keyboard.press(REDO);
  await blankAndMarked(copy, "camera-2", "level");
  await page.keyboard.press(REDO);
  await blankAndMarked(copy, "camera-2", "screen");
  await expect.poll(() => savedRow(request, "camera-2")).toMatchObject({ level: null, screen: null });

  // Filled in again, a cell is a cell like any other, and the status line lets go of the last one.
  for (const [column, value] of [["indicator", ""], ["destination", "7"], ["address", "12"], ["source", "22"], ["level", "3"], ["screen", "0"]] as const) {
    if (column === "indicator") {
      await cell(copy, "camera-2", "indicator").click();
      await page.keyboard.press("Enter");
      await copy.f.getByRole("option", { name: "Tally 2", exact: true }).click();
    } else await typeCell(copy, "camera-2", column, value);
  }
  await expect.poll(() => savedRow(request, "camera-2")).toMatchObject({ address: 12, destination: 7, source: 22, level: 3, screen: 0, indicator: "flag2" });
  await nothingSaid(copy);
  await expect(cell(copy, "camera-2", "status")).not.toContainText("Not set up");
});

test("Delete on a whole camera leaves every cell blank as one step, and a blank name is plain blank", async ({ page, request }) => {
  const copy = await open(page, request);
  await cell(copy, "camera-2", "name").click();
  await cell(copy, "camera-2", "indicator").click({ modifiers: ["Shift"] });
  await page.keyboard.press("Delete");
  await expect(cell(copy, "camera-2", "name")).toHaveText("");
  await expect(cell(copy, "camera-2", "name")).not.toHaveAttribute(INVALID);
  for (const column of [...NUMBERS, "indicator"] as const) await blankAndMarked(copy, "camera-2", column);
  await expect.poll(() => savedRow(request, "camera-2")).toMatchObject({ name: "", router: "", address: null, destination: null, source: null, level: null, screen: null, indicator: null });
  await expect(cell(copy, "camera-2", "status")).toHaveText("Not set up · no Address, Screen, On-air lamp, Output, Source or Level");

  await page.keyboard.press(UNDO);
  await expect(cell(copy, "camera-2", "name")).toHaveText("Camera 2");
  await expect(cell(copy, "camera-2", "indicator")).toHaveText("Tally 2");
  await expect(cell(copy, "camera-2", "destination")).toHaveText("7");
  await expect(cell(copy, "camera-2", "address")).toHaveText("12");
  await expect.poll(() => savedRow(request, "camera-2")).toMatchObject({ name: "Camera 2", address: 12, destination: 7, source: 22, level: 3, screen: 5, indicator: "flag2" });
  await nothingSaid(copy);
  await page.keyboard.press(REDO);
  await blankAndMarked(copy, "camera-2", "destination");
  await blankAndMarked(copy, "camera-2", "indicator");
});

test("an emptied editor leaves the cell blank too, and a camera added after a blank one starts set up", async ({ page, request }) => {
  const copy = await open(page, request);
  await cell(copy, "camera-4", "destination").click();
  await page.keyboard.press("F2");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Enter");
  await blankAndMarked(copy, "camera-4", "destination");
  await expect.poll(async () => (await savedRow(request, "camera-4")).destination).toBe(null);
  await cell(copy, "camera-4", "address").click();
  await page.keyboard.press("Delete");
  await expect.poll(async () => (await savedRow(request, "camera-4")).address).toBe(null);
  // The new camera takes the next number where there is one, and a camera's first values where the one before is blank.
  await copy.f.getByRole("button", { name: "Add camera" }).click();
  await expect.poll(async () => (await savedRows(request)).length).toBe(5);
  expect((await savedRows(request))[4]).toMatchObject({ address: 1, destination: 1, level: 1, screen: 0, indicator: "default" });
});

test("a value typed wrong is still refused, by the cell and the status line and by no toast, and Delete leaves the cell blank", async ({ page, request }) => {
  const copy = await open(page, request);
  const output = "Output is a whole number from 1 to 65536";
  await typeCell(copy, "camera-2", "destination", "abc");
  await expect(cell(copy, "camera-2", "destination")).toHaveText("abc");
  await expect(cell(copy, "camera-2", "destination")).toHaveAttribute(REASON, output);
  await expect(statusLine(copy)).toContainText(output);
  await expect(statusLine(copy)).toHaveAttribute("data-tone", "failure");
  await expect(toasts(copy)).toHaveCount(0);
  // The camera keeps the output it had: a wrong value is not a blank.
  expect((await savedRow(request, "camera-2")).destination).toBe(7);

  // A name pasted on the lamp is no lamp: the reason names the field and what it takes.
  await cell(copy, "camera-3", "name").click();
  await page.keyboard.press("ControlOrMeta+c");
  await cell(copy, "camera-3", "indicator").click();
  await page.keyboard.press("ControlOrMeta+v");
  const lamp = "On-air lamp is one of Default, Tally 1, Tally 2, Tally 3, Tally 4, Left, Text or Right";
  await expect(cell(copy, "camera-3", "indicator")).toHaveAttribute(REASON, lamp);
  await expect(statusLine(copy)).toContainText(lamp);
  await expect(toasts(copy)).toHaveCount(0);
  // Escape lets go of a refused value, and the lamp is as it was.
  await cell(copy, "camera-3", "indicator").click();
  await page.keyboard.press("Escape");
  await expect(cell(copy, "camera-3", "indicator")).not.toHaveAttribute(INVALID);
  await expect(statusLine(copy)).toContainText(output);

  // Delete on the refused output lets go of what was typed and leaves the cell blank.
  await cell(copy, "camera-2", "destination").click();
  await page.keyboard.press("Delete");
  await blankAndMarked(copy, "camera-2", "destination");
  await expect(statusLine(copy)).toContainText(WHY.destination);
  await expect.poll(async () => (await savedRow(request, "camera-2")).destination).toBe(null);
});
