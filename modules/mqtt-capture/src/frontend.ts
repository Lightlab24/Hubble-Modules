import { connectModuleFrontend } from "@hubble/module-sdk/frontend";
import { ModuleStateSchema, ModuleTableRowsSchema } from "@hubble/module-sdk";
import "./frontend.css";

const messages = document.getElementById("messages")!;
const empty = document.getElementById("empty")!;
let previous = "";
try {
  const client = await connectModuleFrontend(window);
  client.subscribe((value) => {
    const parsed = ModuleStateSchema.safeParse(value);
    if (!parsed.success) return;
    const parsedRows = ModuleTableRowsSchema.safeParse(
      parsed.data.values.messagesView,
    );
    if (!parsedRows.success) return;
    const rows = parsedRows.data.slice(0, 100);
    const key = JSON.stringify(rows);
    if (key === previous) return;
    previous = key;
    empty.hidden = rows.length > 0;
    const items = rows.map((row) => {
      const item = document.createElement("li");
      const meta = document.createElement("div");
      meta.className = "metadata";
      const time = document.createElement("time");
      time.textContent = String(row.values.timestamp ?? "");
      const delivery = document.createElement("span");
      delivery.textContent = `${String(row.values.delivery ?? "")} · ${String(row.values.encoding ?? "")}`;
      meta.append(time, delivery);
      const topic = document.createElement("code");
      topic.className = "topic";
      topic.textContent = String(row.values.topic ?? "");
      const payload = document.createElement("pre");
      payload.textContent = String(row.values.payload ?? "");
      item.append(meta, topic, payload);
      return item;
    });
    messages.replaceChildren(...items);
  });
  window.addEventListener("pagehide", () => client.dispose(), { once: true });
} catch (error) {
  empty.hidden = false;
  empty.textContent =
    error instanceof Error ? error.message : "Message view unavailable";
}
