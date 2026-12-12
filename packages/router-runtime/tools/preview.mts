// A preview of one router module's pages, on a simulated router: nothing is sent to equipment.
//
// Serves the built page (modules/<module>/dist/ui) in a sandboxed frame at the address Hubble
// gives it, Hubble's page assets from ROUTER_RENDERER_ASSETS under /api/module-controls/, and
// answers the page's calls from the module's own instance with `simulated: true`.
//
//   node scripts/modules.mjs build <module>
//   ROUTER_MODULE=<module> ROUTER_PREVIEW_PORT=<free port> ROUTER_RENDERER_ASSETS=<assets> \
//     node_modules/.bin/tsx packages/router-runtime/tools/preview.mts
//
// <module> is aja-kumo, blackmagic-videohub, evertz-quartz or ross-ultrix-ogp. The assets folder
// is a built Hubble's renderer/main_window/assets with the page kit (module-page-kit-v1). Open
// / for the Router page, /?entry=settings.html for Routing settings, and add &view=<view> for a
// window's view. POST /__simulate takes any of: holdRoute, releaseRoute, failRoute, failAll,
// failPoll, holdAll, failWrites (each true or false), to hold or fail what the page waits on.
// Like HubDash, the preview ends a closed page's calls and keeps each sheet's zoom across a
// reload (in the browser's storage for this origin).
import { createServer } from "node:http";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";

const ROUTERS = ["aja-kumo", "blackmagic-videohub", "evertz-quartz", "ross-ultrix-ogp"];
const root = path.resolve(import.meta.dirname, "../../..");
const moduleName = process.env.ROUTER_MODULE ?? "ross-ultrix-ogp";
if (!ROUTERS.includes(moduleName)) throw new Error(`ROUTER_MODULE is one of ${ROUTERS.join(", ")}`);
const assets = process.env.ROUTER_RENDERER_ASSETS;
if (!assets) throw new Error("Set ROUTER_RENDERER_ASSETS to a built Hubble's assets folder with the page kit");
const port = Number(process.env.ROUTER_PREVIEW_PORT ?? 0);
const dist = path.join(root, "modules", moduleName, "dist/ui");

const { moduleFieldDefault } = await import(path.join(root, "packages/module-sdk/src/index.ts"));
const { routerSettings } = await import(path.join(root, "packages/router-runtime/src/manifest.ts"));
const moduleDefault = (await import(path.join(root, "modules", moduleName, "src/module.ts"))).default;

const scope = { kind: "connection" as const, workspaceId: randomUUID(), connectionId: randomUUID() };
const reference = {
  kind: "hubble-context-reference",
  formatVersion: 1,
  workspaceId: scope.workspaceId,
  connectionId: scope.connectionId,
  contextId: randomUUID(),
  unresolved: false,
};
const saved = new Map<string, { revision: string | null; value: unknown }>(
  Object.entries({
    "routing-groups": {
      contexts: [
        {
          reference,
          automaticTake: false,
          groups: [
            { id: randomUUID(), name: "Stage Left" },
            { id: randomUUID(), name: "Stage Right" },
          ],
          groupAliases: {},
        },
      ],
    },
    "router-view": {},
    "router-salvos": { salvos: [] },
  }).map(([id, value]) => [id, { revision: null, value }]),
);

// The workspace's documents service: watch waits for the next revision, write may be refused.
const moved = new Set<() => void>();
const untilAborted = (signal?: AbortSignal) =>
  new Promise<never>((_resolve, reject) => {
    if (signal?.aborted) reject(new Error("Cancelled"));
    signal?.addEventListener("abort", () => reject(new Error("Cancelled")), { once: true });
  });
const snapshot = (id: string) => ({
  workspaceId: scope.workspaceId,
  owner: { kind: "connection", connectionId: scope.connectionId, moduleId: `hubble-${moduleName}` },
  id,
  version: 1,
  revision: saved.get(id)!.revision,
  value: structuredClone(saved.get(id)!.value),
  canUndo: false,
  canRedo: false,
});
let failWrites = false;
let holdAll = false;
let failPoll = false;
const services = {
  request: async (service: string, _version: number, raw: any, signal?: AbortSignal) => {
    if (service === "contexts")
      return raw.method === "watch"
        ? untilAborted(signal)
        : { revision: "a".repeat(64), contexts: [{ name: "Router", reference: structuredClone(reference) }] };
    if (service !== "documents") throw new Error(`Unexpected service ${service}`);
    if (!saved.has(raw.id)) saved.set(raw.id, { revision: null, value: null });
    const document = saved.get(raw.id)!;
    if (raw.method === "watch") {
      while (document.revision === raw.afterRevision)
        await new Promise<void>((resolve, reject) => {
          const wake = () => {
            moved.delete(wake);
            resolve();
          };
          moved.add(wake);
          untilAborted(signal).catch((error) => {
            moved.delete(wake);
            reject(error);
          });
        });
      return { status: "document", document: snapshot(raw.id) };
    }
    if (raw.method === "write") {
      if (failWrites) throw new Error("The workspace refused this save.");
      if (raw.expectedRevision !== document.revision) return { status: "conflict", document: snapshot(raw.id) };
      document.value = structuredClone(raw.value);
      document.revision = randomUUID();
      for (const wake of [...moved]) wake();
    }
    return { status: "document", document: snapshot(raw.id) };
  },
};

let state: unknown = null;
const logs: unknown[] = [];
const runtimeDirectory = await mkdtemp(path.join(tmpdir(), "router-preview-"));
const instance = moduleDefault.createInstance({
  connectionEnabled: true,
  runtimeDirectory,
  scope,
  instanceId: randomUUID(),
  settings: {
    ...Object.fromEntries(routerSettings(moduleName).map((field: any) => [field.id, moduleFieldDefault(field)])),
    // The module's own simulator: no address is dialled.
    simulated: true,
    sourceLimit: 40,
    destinationLimit: 40,
  },
  services,
  modules: { publish: async (_id: string, _version: number, value: unknown) => value },
  log: (entry: unknown) => logs.push(entry),
  publishFeedback: () => {},
  publishState: (next: unknown) => {
    state = next;
  },
  publishEvent: () => {},
});
await instance.start();

let holdRoute: Promise<void> | undefined;
let releaseRoute: (() => void) | undefined;
let failRoute = false;
let failAll = false;

// Hubble's side of the page: the frame, the ready and connect handshake, calls and state.
const html = (entry: string, view: string | null) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${moduleName} preview</title>
<style>html,body{margin:0;height:100%;overflow:hidden;background:#141414}iframe{display:block;width:100%;height:100dvh;border:0}</style>
<iframe title="page" sandbox="allow-scripts" src="/api/module-pages/${"a".repeat(43)}/ui/${entry}"></iframe><script>
window.addEventListener('message', event => {
  const frame = document.querySelector('iframe');
  if (frame.contentWindow !== event.source || event.data?.type !== 'hubble.module.frontend.ready.v1' || window.__port) return;
  const channel = new MessageChannel(); const port = channel.port1; window.__port = port;
  port.onmessage = async event => {
    const message = event.data;
    try {
      const response = await fetch('/__rpc?page=${entry}', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(message) });
      const value = await response.json();
      port.postMessage(value.error ? { type: 'error', id: message.id, message: value.error } : { type: 'result', id: message.id, value: value.result });
    } catch { port.postMessage({ type: 'error', id: message.id, message: 'Preview bridge disconnected' }); }
  };
  port.start();
  frame.contentWindow.postMessage({ type: 'hubble.module.frontend.connect.v1', id: event.data.id, window: { view: ${JSON.stringify(view)}, canOpen: false }, features: [] }, '*', [channel.port2]);
});
// HubDash keeps each sheet's zoom for the page, which has no storage of its own in its frame
// (hubble.module.spreadsheet.zoom.v1): this keeps it in the preview's storage the same way, so a
// reload opens each sheet at the zoom it was left at. 100% keeps nothing.
const zoomKey = 'router-preview.sheet-zoom.${moduleName}';
const keptZooms = () => { try { return JSON.parse(localStorage.getItem(zoomKey) || '{}') ?? {}; } catch { return {}; } };
window.addEventListener('message', event => {
  const data = event.data;
  if (event.source !== document.querySelector('iframe').contentWindow || data?.type !== 'hubble.module.spreadsheet.zoom.v1') return;
  if (data.read === true) { event.ports[0]?.postMessage({ zooms: keptZooms() }); event.ports[0]?.close(); return; }
  if (typeof data.sheet !== 'string' || typeof data.ratio !== 'number' || !Number.isFinite(data.ratio)) return;
  const zooms = keptZooms();
  if (Math.abs(data.ratio - 1) < 1e-6) delete zooms[data.sheet]; else zooms[data.sheet] = data.ratio;
  localStorage.setItem(zoomKey, JSON.stringify(zooms));
});
let shown = '';
setInterval(async () => {
  try { const text = await (await fetch('/__state')).text(); if (text === shown) return; shown = text; window.__port?.postMessage({ type: 'state', value: JSON.parse(text) }); } catch {}
}, 50);
</script></html>`;

const types: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" };
const ASSET = /^(?:spreadsheet|controls|slider|workbook-tools)-v1\.js$|^theme-v1\.css$/u;
const HELD = ["route", "refresh", "rename-names", "recall-salvo", "set-automatic-take", "open", "resources", "names"];

const server = createServer(async (request, response) => {
  const url = new URL(request.url!, "http://127.0.0.1");
  const send = (value: unknown, status = 200) => {
    response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    response.end(JSON.stringify(value ?? null));
  };
  const file = (body: Buffer, name: string) => {
    response.writeHead(200, {
      "Content-Type": types[path.extname(name)] ?? "application/octet-stream",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
    });
    response.end(body);
  };
  try {
    if (request.method === "POST") {
      // HubDash ends a page's calls when it closes the page: a call whose page went away (the
      // request was dropped before its answer) is ended the same way here. Without it a closed
      // page's poll held its session for a minute, and the ninth page opened in that minute was
      // refused ("Route stream unavailable").
      const call = new AbortController();
      response.once("close", () => {
        if (!response.writableFinished) call.abort(new Error("Module page closed or changed"));
      });
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const input = JSON.parse(Buffer.concat(chunks).toString() || "{}");
      if (url.pathname === "/__simulate") {
        if (input.holdRoute && !holdRoute) holdRoute = new Promise((resolve) => (releaseRoute = resolve));
        if (input.releaseRoute) {
          releaseRoute?.();
          holdRoute = releaseRoute = undefined;
        }
        if ("failRoute" in input) failRoute = input.failRoute;
        if ("failAll" in input) failAll = input.failAll;
        if ("failPoll" in input) failPoll = input.failPoll;
        if ("holdAll" in input) holdAll = input.holdAll;
        if ("failWrites" in input) failWrites = input.failWrites;
        return send({ updated: true });
      }
      if (input.operation === "state") return send({ result: state });
      if (input.operation !== "call") return send({ error: `Preview does not do ${input.operation}` });
      const settingsPage = url.searchParams.get("page") === "settings.html";
      if (failPoll && (input.commandId === "poll" || input.commandId === "open"))
        return send({ error: "Router stream closed" });
      if (failAll && input.commandId !== "poll") return send({ error: "Module is restarting" });
      if (HELD.includes(input.commandId) || (holdAll && input.commandId !== "poll")) {
        await holdRoute;
        if (failRoute) return send({ error: "The router did not answer." });
      }
      try {
        return send({
          result: await instance.call(
            settingsPage ? "page.routing-settings" : "page.routing",
            {
              sectionId: settingsPage ? "routing-settings" : "router",
              commandId: input.commandId,
              value: input.value ?? null,
            },
            { signal: call.signal, log: () => {} },
          ),
        });
      } catch (error) {
        return send({ error: error instanceof Error ? error.message : "Preview request failed" });
      }
    }
    if (url.pathname === "/") {
      response.writeHead(200, { "Content-Type": "text/html" });
      return void response.end(html(url.searchParams.get("entry") ?? "index.html", url.searchParams.get("view")));
    }
    if (url.pathname === "/__state") return send(state);
    if (url.pathname === "/__logs") return send(logs.slice(-20));
    if (url.pathname.startsWith("/api/module-controls/")) {
      const name = path.basename(url.pathname);
      return file(await readFile(path.join(assets, ASSET.test(name) ? `module-${name}` : name)), name);
    }
    if (url.pathname.includes("/ui/")) {
      const name = path.basename(url.pathname);
      return file(await readFile(path.join(dist, name)), name);
    }
    response.writeHead(404).end();
  } catch (error) {
    if (!response.headersSent) send({ error: String(error) }, 500);
    else response.end();
  }
});
server.listen(port, "127.0.0.1", () => {
  const address = server.address();
  console.log(`${moduleName} preview on http://127.0.0.1:${typeof address === "object" && address ? address.port : port}/`);
});
const stop = async () => {
  instance.dispose();
  server.close();
  await rm(runtimeDirectory, { recursive: true, force: true });
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
