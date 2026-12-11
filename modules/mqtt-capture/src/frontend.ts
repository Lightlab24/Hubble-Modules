import { connectModuleFrontend } from "@hubble/module-sdk/frontend";
import { ModuleStateSchema, ModuleTableRowsSchema } from "@hubble/module-sdk";
import "./frontend.css";

const messages = document.getElementById("messages")!;
const empty = document.getElementById("empty")!;
const problem = document.getElementById("problem")!;
const problemText = document.getElementById("problem-text")!;
const NO_MESSAGES = "No messages yet. Start a capture to see incoming traffic.";

/** One list item per message id, kept for as long as the message is shown. */
const items = new Map<string, { element: HTMLLIElement; key: string }>();

function fill(item: HTMLLIElement, values: Record<string, unknown>): void {
  const meta = document.createElement("div");
  meta.className = "metadata";
  const time = document.createElement("time");
  time.textContent = String(values.timestamp ?? "");
  const delivery = document.createElement("span");
  delivery.textContent = `${String(values.delivery ?? "")} · ${String(values.encoding ?? "")}`;
  meta.append(time, delivery);
  const topic = document.createElement("code");
  topic.className = "topic";
  topic.textContent = String(values.topic ?? "");
  const payload = document.createElement("pre");
  payload.textContent = String(values.payload ?? "");
  item.replaceChildren(meta, topic, payload);
}

/** Writes only when the words differ, so an unchanged state touches nothing. */
function say(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

function show(text: string | null): void {
  if (empty.hidden !== (text === null)) empty.hidden = text === null;
  say(empty, text ?? "");
}

function fail(text: string | null): void {
  if (problem.hidden !== (text === null)) problem.hidden = text === null;
  say(problemText, text ?? "");
  if (text !== null) show(null);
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
  let before = messages.firstElementChild;
  for (const row of rows) {
    const key = JSON.stringify(row.values);
    let item = items.get(row.id);
    if (!item) {
      item = { element: document.createElement("li"), key: "" };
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
  if (rows.length) show(null);
  else show(NO_MESSAGES);
}

document.getElementById("retry")!.addEventListener("click", () => {
  location.reload();
});

show("Connecting to Hubble…");
try {
  const client = await connectModuleFrontend(window);
  client.subscribe((value) => {
    const parsed = ModuleStateSchema.safeParse(value);
    const parsedRows = parsed.success
      ? ModuleTableRowsSchema.safeParse(parsed.data.values.messagesView)
      : undefined;
    if (!parsedRows?.success) {
      // Whatever is already listed stays; the transcript itself is not affected.
      fail(
        "The message list could not be read. The transcript is not affected: stop the capture, then copy or export it.",
      );
      return;
    }
    fail(null);
    draw(parsedRows.data.slice(0, 100));
  });
  window.addEventListener("pagehide", () => client.dispose(), { once: true });
} catch {
  fail("The message list could not connect to Hubble.");
}
