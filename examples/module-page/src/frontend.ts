import { confirm, mountSwitch, showToast } from "@hubble/module-sdk/controls";
import { connectModuleFrontend } from "@hubble/module-sdk/frontend";
import "./frontend.css";
import modulePackage from "../package.json" with { type: "json" };

// The header shows this build's version beside the module's name.
document.getElementById("app-version")!.textContent = `v${modulePackage.version}`;

interface Device {
  id: string;
  name: string;
  address: string;
  /** Shown before the backend has answered. */
  pending?: boolean;
}

const element = <T extends HTMLElement>(id: string) =>
  document.querySelector<T>(`#${id}`)!;
// Writing the same text again would drop a highlight a person is copying from.
const setText = (node: Element, value: string) => {
  if (node.textContent !== value) node.textContent = value;
};
const fail = (title: string, error: unknown) =>
  void showToast({
    kind: "failure",
    title,
    message: error instanceof Error ? error.message : String(error),
  });

const lifetime = new AbortController();
window.addEventListener("pagehide", () => lifetime.abort(), { once: true });

// What the page shows. An edit changes it at once; the backend's state replaces it.
let devices: Device[] = [];
let polling = true;
let loaded = false;
let saving = 0;
let draft = 0;

function draw() {
  element("loading").hidden = loaded;
  element("empty").hidden = !loaded || devices.length > 0;
  element<HTMLButtonElement>("add-device").disabled = !loaded;
  setText(element("device-count"), String(devices.length));
  const fleet = element("fleet");
  fleet.dataset.tone = !loaded
    ? "idle"
    : devices.length === 0
      ? "idle"
      : polling
        ? "ok"
        : "warn";
  setText(
    element("fleet-status"),
    !loaded
      ? "Loading workspace…"
      : devices.length === 0
        ? "No devices"
        : `${devices.length} ${devices.length === 1 ? "device" : "devices"}${polling ? "" : ", polling off"}`,
  );
  setText(
    element("save-status"),
    !loaded ? "Loading…" : saving > 0 ? "Saving…" : "Workspace saved",
  );
  // Keep each row's element and change only what differs.
  const body = element("rows");
  const rows = new Map(
    [...body.children].map((row) => [(row as HTMLElement).dataset.id, row]),
  );
  for (const device of devices) {
    let row = rows.get(device.id) as HTMLTableRowElement | undefined;
    rows.delete(device.id);
    if (!row) {
      row = document.createElement("tr");
      row.dataset.id = device.id;
      row.append(
        document.createElement("td"),
        Object.assign(document.createElement("td"), {
          className: "hubble-copyable",
        }),
        document.createElement("td"),
      );
      const remove = Object.assign(document.createElement("button"), {
        className: "quiet",
        textContent: "Remove",
      });
      remove.addEventListener("click", () => void removeDevice(device.id));
      row.lastElementChild!.append(remove);
    }
    row.dataset.pending = String(device.pending === true);
    setText(row.children[0]!, device.name);
    setText(row.children[1]!, device.address);
    (row.querySelector("button") as HTMLButtonElement).disabled =
      device.pending === true;
    if (body.children[devices.indexOf(device)] !== row) body.append(row);
  }
  for (const row of rows.values()) row.remove();
  pollingSwitch?.refresh();
}

/** Runs one backend command and keeps the footer honest while it is on its way. */
async function save(commandId: string, value: unknown = null) {
  saving++;
  draw();
  try {
    await page.call(commandId, value as never);
  } finally {
    saving--;
    draw();
  }
}

async function addDevice() {
  // The row shows at once. The backend's state replaces it, or a refusal takes it back.
  const placeholder: Device = {
    id: `draft-${++draft}`,
    name: "New device",
    address: "",
    pending: true,
  };
  devices = [...devices, placeholder];
  try {
    await save("add");
  } catch (error) {
    fail("Device not added", error);
  } finally {
    devices = devices.filter((device) => device !== placeholder);
    draw();
  }
}

async function removeDevice(id: string) {
  const device = devices.find((item) => item.id === id);
  if (!device) return;
  if (
    !(await confirm({
      title: `Remove ${device.name}?`,
      message: "Its row is taken out of the list.",
      confirmLabel: "Remove",
      danger: true,
    }))
  )
    return;
  const before = devices;
  devices = devices.filter((item) => item.id !== id);
  try {
    await save("remove", id);
  } catch (error) {
    devices = before;
    draw();
    fail(`${device.name} not removed`, error);
  }
}

async function setPolling(on: boolean) {
  const before = polling;
  polling = on;
  try {
    await save("set-polling", on);
  } catch (error) {
    polling = before;
    draw();
    fail("Polling not changed", error);
  }
}

element("add-device").addEventListener("click", () => void addDevice());
element("empty-add").addEventListener("click", () => void addDevice());
draw();

let pollingSwitch: Awaited<ReturnType<typeof mountSwitch>> | undefined;
const page = await connectModuleFrontend(window, lifetime.signal);
lifetime.signal.addEventListener("abort", () => page.dispose(), { once: true });

function follow(state: unknown) {
  const values = (state as { values?: Record<string, unknown> } | null)?.values;
  if (!values) return;
  const drafts = devices.filter((device) => device.pending);
  devices = [...((values.devices as Device[] | undefined) ?? []), ...drafts];
  // A switch the operator just flipped is not pulled back by an older report.
  if (saving === 0 && typeof values.polling === "boolean")
    polling = values.polling;
  loaded = true;
  draw();
}
try {
  follow(await page.state());
  page.subscribe(follow);
  pollingSwitch = await mountSwitch({
    root: element("polling"),
    label: "Polling",
    layout: "inline",
    getState: () => ({ checked: polling, disabled: !loaded }),
    onCheckedChange: (checked) => void setPolling(checked),
  });
} catch (error) {
  setText(element("fleet-status"), "Not connected");
  element("fleet").dataset.tone = "bad";
  setText(
    element("loading"),
    error instanceof Error ? error.message : String(error),
  );
}
