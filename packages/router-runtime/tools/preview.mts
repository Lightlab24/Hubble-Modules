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
//
// It also plays Hubble's part for a page's own settings (module-frontend-connection-settings-v1):
// it reads them, checks a save with the module's rules, restarts the module with what was saved
// and reloads the page, as Hubble does. The Router page stays open through a restart when its
// section says so (restart: "keep-open", module-frontend-restart-v1): as in Hubble, its calls
// fail with "Module is restarting" until the new run is up, and then it hears `restarted`. A
// save that turns the simulator off points the module at a closed port on 127.0.0.1, whatever
// address was typed, so the router reconnects forever and nothing leaves this Mac. Open /?entry=settings-tab.html for the Settings tab alone, and add
// &features=none for a Hubble without the feature. POST /__simulate also takes failSettings.
// ROUTER_PREVIEW_VIEW='{"zoom":125}' opens the page from a "router-view" document an earlier
// version saved, and GET /__document?id=router-view reads a document as it is saved.
import { createServer, type Server } from "node:http";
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
// Whether the Router page's section stays open through a restart, as the built manifest says.
const keepOpen = (
  JSON.parse(await readFile(path.join(root, "modules", moduleName, "dist/hubble-module.json"), "utf8")) as {
    pages?: { sections?: { id?: string; restart?: string }[] }[];
  }
).pages?.some((page) => page.sections?.some((section) => section.id === "router" && section.restart === "keep-open")) === true;

const { moduleFieldDefault, validateModuleFields } = await import(path.join(root, "packages/module-sdk/src/index.ts"));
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
    // ROUTER_PREVIEW_VIEW opens the page from a "router-view" an earlier version saved, such as
    // '{"zoom":125}' for its Router zoom at 125% (owner decision 35).
    "router-view": JSON.parse(process.env.ROUTER_PREVIEW_VIEW ?? "{}") as unknown,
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
const fields = routerSettings(moduleName) as any[];
// What Module Connections holds for this connection. The module runs with these, except that a
// real router's address is never dialled (see closedPort).
let savedSettings: Record<string, unknown> = {
  ...Object.fromEntries(fields.map((field) => [field.id, moduleFieldDefault(field)])),
  // The module's own simulator: no address is dialled.
  simulated: true,
  sourceLimit: Number(process.env.ROUTER_PREVIEW_SOURCES ?? 40),
  destinationLimit: Number(process.env.ROUTER_PREVIEW_DESTINATIONS ?? 40),
};
/** A port on this Mac that nothing listens on: taken, then let go. */
const closedPort = await new Promise<number>((resolve) => {
  const probe: Server = createServer();
  probe.listen(0, "127.0.0.1", () => {
    const address = probe.address();
    probe.close(() => resolve(typeof address === "object" && address ? address.port : 9));
  });
});
let generation = 0;
const startInstance = async () => {
  const running = moduleDefault.createInstance({
    connectionEnabled: true,
    runtimeDirectory,
    scope,
    instanceId: randomUUID(),
    settings:
      savedSettings.simulated === true
        ? savedSettings
        : { ...savedSettings, host: "127.0.0.1", port: closedPort },
    services,
    modules: { publish: async (_id: string, _version: number, value: unknown) => value },
    log: (entry: unknown) => logs.push(entry),
    publishFeedback: () => {},
    publishState: (next: unknown) => {
      state = next;
    },
    publishEvent: () => {},
  });
  await running.start();
  return running;
};
let instance = await startInstance();
let failSettings = false;
/** Between two runs: every call fails as Hubble fails it, and calls still waiting end so. */
let restarting = false;
/** What the section declares: every setting but a secret, which never reaches a page. */
const declaredSettings = fields.filter((field) => field.secret !== true).map((field) => field.id as string);

let holdRoute: Promise<void> | undefined;
let releaseRoute: (() => void) | undefined;
let failRoute = false;
let failAll = false;

// Hubble's side of the page: the frame, the ready and connect handshake, calls and state.
const html = (entry: string, view: string | null, features: readonly string[]) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${moduleName} preview</title>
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
  frame.contentWindow.postMessage({ type: 'hubble.module.frontend.connect.v1', id: event.data.id, window: { view: ${JSON.stringify(view)}, canOpen: false }, features: ${JSON.stringify(features)} }, '*', [channel.port2]);
});
// HubDash tells the page where it sits (hubble.module.page-layout.v1), and Hubble's page kit holds
// a pan at the root of a full-page page and hands one on from a page of sections: the Router page
// fills the window, and its Button Matrix settings are a section in a page that scrolls. ?layout=
// says otherwise.
const pageLayout = new URLSearchParams(location.search).get('layout') || ${JSON.stringify(entry === "settings.html" ? "sections" : "full-page")};
window.addEventListener('message', event => {
  if (event.source !== document.querySelector('iframe').contentWindow || event.data?.type !== 'hubble.module.page-layout.v1') return;
  event.ports[0]?.postMessage({ layout: pageLayout }); event.ports[0]?.close();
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
// Hubble opens a page again for each run of its module, unless it stays open: so does this.
let run = null;
setInterval(async () => {
  try {
    const next = await (await fetch('/__generation')).text();
    if (run !== null && next !== run) {
      // A page that stays open hears of the new run; any other page is opened again.
      if (${JSON.stringify(keepOpen)} && window.__port && !location.search.includes('entry=')) window.__port.postMessage({ type: 'restarted' });
      else { window.__port = undefined; document.querySelector('iframe').src = document.querySelector('iframe').src; }
    }
    run = next;
  } catch {}
}, 250);
let shown = '';
setInterval(async () => {
  try { const text = await (await fetch('/__state')).text(); if (text === shown) return; shown = text; window.__port?.postMessage({ type: 'state', value: JSON.parse(text) }); } catch {}
}, 50);
</script></html>`;

let settingsTabBuild: Promise<Map<string, Buffer>> | undefined;
const settingsTab = async (name: string): Promise<Buffer> => {
  settingsTabBuild ??= (async () => {
    const { build } = await import("esbuild");
    const out = await build({
      entryPoints: [path.join(import.meta.dirname, "settings-tab-preview.tsx")],
      bundle: true,
      write: false,
      format: "esm",
      platform: "browser",
      target: "es2022",
      define: { "process.env.NODE_ENV": '"production"' },
      jsx: "automatic",
      outdir: "/out",
      entryNames: "settings-tab",
      loader: { ".svg": "text" },
    });
    const files = new Map(out.outputFiles.map((item) => [path.basename(item.path), Buffer.from(item.contents)]));
    files.set(
      "settings-tab.html",
      Buffer.from(
        '<!doctype html><html lang="en"><head><meta charset="UTF-8"><title>Router settings</title><link rel="stylesheet" href="/api/module-controls/theme-v1.css"><link rel="stylesheet" href="settings-tab.css"></head><body><div id="root"></div><script type="module" src="settings-tab.js"></script></body></html>',
      ),
    );
    return files;
  })();
  const found = (await settingsTabBuild).get(name);
  if (!found) throw new Error(`No ${name}`);
  return found;
};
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
        if ("failSettings" in input) failSettings = input.failSettings;
        return send({ updated: true });
      }
      if (input.operation === "state") return send({ result: state });
      if (input.operation === "settings-read")
        return send({
          result: Object.fromEntries(
            declaredSettings.flatMap((id) => (savedSettings[id] === undefined ? [] : [[id, savedSettings[id]]])),
          ),
        });
      if (input.operation === "open-connections")
        return send({ error: "Module Connections is not available in the preview" });
      if (input.operation === "settings") {
        // Hubble's settings save: only declared settings, checked as Module Connections checks
        // them, refused as a whole, then the module restarts with them.
        if (Object.keys(input.values).some((id) => !declaredSettings.includes(id)))
          return send({ error: "This page did not declare that setting" });
        if (holdAll) await holdRoute;
        if (failSettings) return send({ error: "The workspace refused this save." });
        const next = { ...savedSettings, ...input.values };
        try {
          validateModuleFields(fields, next);
        } catch (error) {
          return send({ error: error instanceof Error ? error.message : "Invalid settings" });
        }
        savedSettings = next;
        send({ result: null });
        // The module stops and starts again with what was saved; the page then reloads, or, for a
        // page that stays open, hears that the module restarted.
        setTimeout(() => {
          void (async () => {
            restarting = true;
            await instance.dispose();
            instance = await startInstance();
            restarting = false;
            generation++;
          })();
        }, 300);
        return;
      }
      if (input.operation !== "call") return send({ error: `Preview does not do ${input.operation}` });
      if (restarting) return send({ error: "Module is restarting" });
      const settingsPage = url.searchParams.get("page") === "settings.html";
      if (failPoll && (input.commandId === "poll" || input.commandId === "open"))
        return send({ error: "Router stream closed" });
      if (failAll && input.commandId !== "poll") return send({ error: "Module is restarting" });
      if (HELD.includes(input.commandId) || (holdAll && input.commandId !== "poll")) {
        await holdRoute;
        if (failRoute) return send({ error: "The router did not answer." });
      }
      try {
        const run = instance;
        const ending = new Promise<never>((_resolve, reject) => {
          // A call the stopped run had not answered fails as Hubble fails it.
          const check = setInterval(() => {
            if (restarting || run !== instance) {
              clearInterval(check);
              reject(new Error("Module is restarting"));
            }
          }, 20);
          response.once("close", () => clearInterval(check));
        });
        ending.catch(() => {});
        return send({
          result: await Promise.race([ending, run.call(
            settingsPage ? "page.routing-settings" : "page.routing",
            {
              sectionId: settingsPage ? "routing-settings" : "router",
              commandId: input.commandId,
              value: input.value ?? null,
            },
            { signal: call.signal, log: () => {} },
          )]),
        });
      } catch (error) {
        return send({ error: error instanceof Error ? error.message : "Preview request failed" });
      }
    }
    if (url.pathname === "/") {
      response.writeHead(200, { "Content-Type": "text/html" });
      return void response.end(
        html(
          url.searchParams.get("entry") ?? "index.html",
          url.searchParams.get("view"),
          url.searchParams.get("features") === "none"
            ? []
            : ["module-frontend-settings-v1", "module-frontend-connection-settings-v1", "module-frontend-restart-v1"],
        ),
      );
    }
    if (url.pathname === "/__generation") return send(generation);
    if (url.pathname === "/__state") return send(state);
    if (url.pathname === "/__logs") return send(logs.slice(-20));
    // A saved document as an export would write it: GET /__document?id=router-view.
    if (url.pathname === "/__document")
      return send(saved.get(url.searchParams.get("id") ?? "")?.value ?? null);
    if (url.pathname.startsWith("/api/module-controls/")) {
      const name = path.basename(url.pathname);
      return file(await readFile(path.join(assets, ASSET.test(name) ? `module-${name}` : name)), name);
    }
    if (url.pathname.includes("/ui/")) {
      const name = path.basename(url.pathname);
      // The Settings tab alone, built from the source by the preview: the frame mounts it in
      // the Router page itself.
      if (name.startsWith("settings-tab.")) return file(await settingsTab(name), name);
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
