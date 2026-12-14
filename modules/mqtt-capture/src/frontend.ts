import { connectModuleFrontend } from "@hubble/module-sdk/frontend";
import { attachPage } from "@hubble/module-sdk/page-kit";
import { ModuleStateSchema, ModuleTableRowsSchema } from "@hubble/module-sdk";
import "./frontend.css";

const page = document.getElementById("page")!;
const messages = document.getElementById("messages")!;
const loading = document.getElementById("loading")!;
/** The failed state, put in the region only while there is a failure (see fail). */
const problem = (
  document.getElementById("problem-state") as HTMLTemplateElement
).content.firstElementChild!.cloneNode(true) as HTMLElement;
const problemTitle = problem.querySelector<HTMLElement>("#problem-title")!;
const problemText = problem.querySelector<HTMLElement>("#problem-text")!;

/** One table row per message id, kept for as long as the message is shown. */
const items = new Map<string, { element: HTMLTableRowElement; key: string }>();

/** The one row of an empty table: why it is empty and the first step. */
const none = document.createElement("tr");
none.setAttribute("data-hubble-table-empty", "");
const noneCell = document.createElement("td");
noneCell.colSpan = 4;
noneCell.textContent =
  "No messages yet. Start a capture to see incoming traffic.";
none.append(noneCell);

function cell(kind?: "secondary"): HTMLTableCellElement {
  const element = document.createElement("td");
  if (kind) element.setAttribute("data-hubble-table-cell", kind);
  return element;
}

function fill(
  item: HTMLTableRowElement,
  values: Record<string, unknown>,
): void {
  const time = cell("secondary");
  const stamp = document.createElement("time");
  stamp.textContent = String(values.timestamp ?? "");
  time.append(stamp);
  const delivery = cell("secondary");
  delivery.textContent = `${String(values.delivery ?? "")} · ${String(values.encoding ?? "")}`;
  const topic = cell();
  const topicText = document.createElement("code");
  topicText.textContent = String(values.topic ?? "");
  topic.append(topicText);
  const payload = cell();
  const payloadText = document.createElement("pre");
  payloadText.textContent = String(values.payload ?? "");
  payload.append(payloadText);
  item.replaceChildren(time, delivery, topic, payload);
}

/** Writes only when the words differ, so an unchanged state touches nothing. */
function say(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

/**
 * The failed state: what is already listed stays under it, and is never cleared. It is in the
 * region only while there is a failure, since Hubble dims the list under any failed state the
 * region holds, hidden or not.
 */
function fail(problemWords: { title: string; text: string } | null): void {
  if (problemWords === null) problem.remove();
  else if (!problem.isConnected) page.append(problem);
  say(problemTitle, problemWords?.title ?? "");
  say(problemText, problemWords?.text ?? "");
  if (problemWords !== null) loading.hidden = true;
}

/**
 * Changes only what changed. Rows already shown keep their element, so a text selection
 * survives a new message, and when the list is scrolled the rows on screen stay where they
 * are: the height added above them is added to the scroll offset.
 */
function draw(
  rows: readonly { id: string; values: Record<string, unknown> }[],
) {
  const wanted = new Set(rows.map((row) => row.id));
  for (const [id, item] of items)
    if (!wanted.has(id)) {
      item.element.remove();
      items.delete(id);
    }
  const scroller = document.scrollingElement ?? document.documentElement;
  // The first row still on screen, and where it is, before anything is added above it.
  const anchor =
    scroller.scrollTop > 0
      ? [...items.values()].find(
          (item) => item.element.getBoundingClientRect().bottom > 0,
        )?.element
      : undefined;
  const anchorTop = anchor?.getBoundingClientRect().top ?? 0;
  if (rows.length) none.remove();
  let before = messages.firstElementChild;
  for (const row of rows) {
    const key = JSON.stringify(row.values);
    let item = items.get(row.id);
    if (!item) {
      item = { element: document.createElement("tr"), key: "" };
      items.set(row.id, item);
    }
    if (item.key !== key) {
      fill(item.element, row.values);
      item.key = key;
    }
    if (item.element === before) before = before.nextElementSibling;
    else messages.insertBefore(item.element, before);
  }
  if (anchor?.isConnected)
    scroller.scrollTop += anchor.getBoundingClientRect().top - anchorTop;
  if (!rows.length && !none.isConnected) messages.append(none);
  loading.hidden = true;
}

problem.querySelector("#retry")!.addEventListener("click", () => {
  location.reload();
});

try {
  const attached = await attachPage({ root: page });
  const client = await connectModuleFrontend(window);
  client.subscribe((value) => {
    const parsed = ModuleStateSchema.safeParse(value);
    const parsedRows = parsed.success
      ? ModuleTableRowsSchema.safeParse(parsed.data.values.messagesView)
      : undefined;
    if (!parsedRows?.success) {
      // Whatever is already listed stays; the transcript itself is not affected.
      fail({
        title: "The message list could not be read",
        text: "The transcript is not affected: stop the capture, then copy or export it.",
      });
      return;
    }
    fail(null);
    draw(parsedRows.data.slice(0, 100));
  });
  window.addEventListener(
    "pagehide",
    () => {
      client.dispose();
      attached.dispose();
    },
    { once: true },
  );
} catch {
  fail({
    title: "The message list could not connect to Hubble",
    text: "No messages can be shown until it does. A capture that is running is not affected.",
  });
}
