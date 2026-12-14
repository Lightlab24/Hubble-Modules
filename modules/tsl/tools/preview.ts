// Runs the built TSL Tally page against the real backend, outside Hubble, with a pretend Ross
// switcher on this computer. The page sits in the same kind of sandboxed frame Hubble gives it,
// and the shared control files are read, unchanged, from an installed Hubble
// (TSL_RENDERER_ASSETS). Nothing here reaches a real switcher unless TSL_PREVIEW_SWITCHER names
// one: then the page talks to that switcher, this computer's real addresses are used, and the
// pretend switcher sends no tally.
import dgram from "node:dgram";
import net from "node:net";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { ModuleContext, ModuleInstance } from "@hubble/module-sdk";
import { createTslModule } from "../src/module.js";
import { PAGE_ID, PAGE_SECTION_ID, PAGE_SETTINGS, localAddresses } from "../src/page.js";
import { defaultSwitcherDocument, SWITCHER_DOCUMENT_ID } from "../src/setup.js";
import { defaultRoutingDocument, ROUTING_DOCUMENT_ID, type RoutingRow } from "../src/routing.js";
import { FAKE_DRIVER, FakeSwitcher, realDevices } from "../test/fixtures/fake-switcher.js";
import { packet31, packet50, stream50 } from "../test/fixtures/tsl-packets.js";

const assets = process.env.TSL_RENDERER_ASSETS || "/Applications/Hubble.app/Contents/Library/HubbleAgent/renderer/main_window/assets";
const port = Number(process.env.TSL_PREVIEW_PORT || 43197);
const captured = JSON.parse(await readFile(path.resolve("tools/preview-displays.json"), "utf8")) as { address: number; label: string; left: number; text: number; right: number }[];

// ----- The pretend switcher: the three devices the real one had, and tally for whoever it points at here. -----
const fake = await FakeSwitcher.start({ chatter: true });
let program = 2;
let preview = 3;
const control = (address: number, original: { left: number; text: number; right: number }) =>
  address <= 24
    ? (address === program ? 1 : 0) | ((address === program ? (address === preview ? 3 : 1) : address === preview ? 2 : 0) << 2) | ((address === preview ? 2 : 0) << 4)
    : original.right | (original.text << 2) | (original.left << 4);
const tcpLinks = new Map<string, net.Socket>();
const sendTally = (onlyChanged: boolean) => {
  for (const device of fake.devices) {
    if (device.type !== 11 || !device.enabled || device.ip !== "127.0.0.1") continue;
    const five = device.driverKey === FAKE_DRIVER.tsl5;
    const rows = captured.filter((row) => (five ? true : row.address <= 126) && (!onlyChanged || row.address <= 24));
    const packets = rows.map((row) =>
      five
        ? packet50(device.screen, [{ address: row.address, control: control(row.address, row), label: row.label }])
        : packet31(row.address, (row.address === preview ? 1 : 0) | (row.address === program ? 2 : 0), row.label.slice(0, 16)),
    );
    if (device.transport === 1) {
      const socket = dgram.createSocket("udp4");
      let left = packets.length;
      for (const packet of packets) socket.send(packet, device.port, device.ip, () => --left || socket.close());
      if (!packets.length) socket.close();
    } else {
      const key = `${device.ip}:${device.port}`;
      let socket = tcpLinks.get(key);
      if (!socket || socket.destroyed) {
        socket = net.connect(device.port, device.ip);
        socket.on("error", () => socket?.destroy());
        tcpLinks.set(key, socket);
      }
      for (const packet of packets) socket.write(five ? stream50(packet) : packet);
    }
  }
};
const realSwitcher = process.env.TSL_PREVIEW_SWITCHER || "";
let ticks = 0;
setInterval(() => {
  if (realSwitcher) return;
  // A cut every few seconds, and everything again now and then, as the real switcher does.
  // Every fourth cut leaves program and preview on the same input, which a Ross switcher
  // sends as green, amber and red together.
  if (++ticks % 3 === 0) [program, preview] = [preview, ticks % 12 === 0 ? preview : (preview % 8) + 1];
  sendTally(ticks % 20 !== 0);
}, 1000).unref();

// ----- A pretend Hubble: settings, the saved document, and a restart when a setting is saved. -----
const startingSettings = (): Record<string, unknown> => ({
  name: "TSL Tally Main",
  routingPeer: "",
  protocol: process.env.TSL_PREVIEW_PROTOCOL || "3.1",
  transport: process.env.TSL_PREVIEW_TRANSPORT || "tcp",
  bindAddress: "0.0.0.0",
  port: Number(process.env.TSL_PREVIEW_LISTEN_PORT || 45727),
  sourceAddress: "",
  staleAfterMs: 0,
});
const settings: Record<string, unknown> = startingSettings();
const startingSwitcher = () => ({ id: SWITCHER_DOCUMENT_ID, version: 1, revision: null as string | null, value: { ...defaultSwitcherDocument(), host: realSwitcher || (process.env.TSL_PREVIEW_EMPTY ? "" : `127.0.0.1:${fake.port}`) } });
let saved = startingSwitcher();
// The camera mappings. TSL_PREVIEW_CAMERAS=n starts with n cameras on the pretend router,
// TSL addresses 1..n to output 2 from sources 21.., as the live workspace has them.
const ROUTER_BINDING = "preview-router";
const cameraCount = Number(process.env.TSL_PREVIEW_CAMERAS || 0);
const startingRouting = () => ({
  id: ROUTING_DOCUMENT_ID,
  version: 1,
  revision: null as string | null,
  value: {
    ...defaultRoutingDocument(),
    rows: Array.from({ length: cameraCount }, (_, index): RoutingRow => ({
      id: `camera-${index + 1}`,
      name: `Camera ${index + 1}`,
      enabled: true,
      screen: 0,
      address: index + 1,
      indicator: "default",
      router: ROUTER_BINDING,
      destination: 2,
      source: 21 + index,
      level: 1,
    })),
  } as unknown,
});
let routingSaved = startingRouting();
// A pretend router module, reached through module exchange as a real one is. Routes are recorded.
const routes: { at: number; source: number; destination: number; level: number }[] = [];
const routerPeer = { kind: "connection" as const, connectionId: "33333333-3333-4333-8333-333333333333", moduleId: "hubble-pretend-router" };
let routerReady = true;
let routerListener: ((event: unknown) => void) | undefined;
const tellRouter = () => {
  routerListener?.({ kind: "data", provider: routerPeer, generation: "router-run-1", observedAt: new Date().toISOString(), id: "router", version: 1, value: { ready: routerReady } });
  tellRoutes();
};
// What the pretend router has on its outputs ("destination:level" → source), shared as a real
// router shares it: `routes` v1 is a change signal, and a query reads the outputs asked for.
// It starts with each output the cameras use on the first camera's source there.
const startingCrosspoints = () => {
  const map = new Map<string, number>();
  for (const row of (startingRouting().value as { rows: RoutingRow[] }).rows)
    if (row.router === ROUTER_BINDING && !map.has(`${row.destination}:${row.level}`)) map.set(`${row.destination}:${row.level}`, row.source ?? 0);
  return map;
};
let crosspoints = startingCrosspoints();
/** The router takes routes without making them (all, or to these outputs), as a router that fails silently. */
let ignoreRoutes: boolean | number[] = false;
/** An older router module, which shares no routes. */
let routerReportsRoutes = true;
let routesRevision = 0;
let routesListener: ((event: unknown) => void) | undefined;
const tellRoutes = () =>
  routesListener?.({ kind: "data", provider: routerPeer, generation: "router-run-1", observedAt: new Date().toISOString(), id: "routes", version: 1, value: { ready: routerReady, revision: ++routesRevision } });
// TSL_PREVIEW_OLD_ROUTER=1 adds a second router that, like a router module before routes v1, reports none.
const OLD_ROUTER_BINDING = "preview-old-router";
const oldRouterPeer = { kind: "connection" as const, connectionId: "44444444-4444-4444-8444-444444444444", moduleId: "hubble-pretend-old-router" };
const withOldRouter = !!process.env.TSL_PREVIEW_OLD_ROUTER;
let writes = 0;
let holdSaves: Promise<void> | undefined;
let releaseSaves: (() => void) | undefined;
let failNextSave = false;
let failNextSettings = false;
/** Hubble takes a moment to save a setting and restart the module. Zero unless a check asks. */
let settingsDelayMs = 0;
/** While the module is between two runs, Hubble answers a page's calls with this. */
let restartingNow = false;
/** What the stopped run was still being asked ends there, as it does in Hubble. */
let running = new AbortController();
let generation = 0;
const logs: unknown[] = [];
let state: unknown = null;
/** Page commands running now: Hubble takes a document save only from inside one. */
let commands = 0;
/** What each saved document went through, for checks: writes that landed, and saves refused as stale. */
const counts = { switcherWrites: 0, routingWrites: 0, switcherConflicts: 0, routingConflicts: 0, settingsSaves: 0 };
/** How many times the open pages asked each command, for checks that an idle page asks nothing more. */
const calls: Record<string, number> = {};
const services = {
  async request(_service: string, _version: number, input: { method: string; id?: string; expectedRevision?: string | null; value?: typeof saved.value }) {
    if (input.method === "write" && !commands) throw new Error("Document edits require an active command");
    if (input.id === ROUTING_DOCUMENT_ID) {
      if (input.method === "write") {
        await holdSaves;
        if (failNextSave) {
          failNextSave = false;
          throw new Error("The workspace refused this save.");
        }
        if (input.expectedRevision !== routingSaved.revision) {
          counts.routingConflicts++;
          return { status: "conflict", document: routingSaved };
        }
        counts.routingWrites++;
        routingSaved = { ...routingSaved, revision: `rev-${++writes}`, value: structuredClone(input.value as unknown) };
      }
      return { status: "document", document: routingSaved };
    }
    if (input.method === "write") {
      await holdSaves;
      if (failNextSave) {
        failNextSave = false;
        throw new Error("The workspace refused this save.");
      }
      if (input.expectedRevision !== saved.revision) {
        counts.switcherConflicts++;
        return { status: "conflict", document: saved };
      }
      counts.switcherWrites++;
      saved = { ...saved, revision: `rev-${++writes}`, value: structuredClone(input.value!) };
    }
    return { status: "document", document: saved };
  },
};
/** This computer's addresses, or the ones TSL_PREVIEW_ADDRESSES names instead. */
function previewAddresses(): { id: string; label: string }[] {
  const named = process.env.TSL_PREVIEW_ADDRESSES;
  if (named === undefined) return localAddresses();
  return named
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((address) => ({ id: address, label: `${address} · preview` }));
}
const runtimeDirectory = await mkdtemp(path.join(os.tmpdir(), "tsl-preview-"));
const module = createTslModule(
  realSwitcher
    ? {}
    : {
        // The pretend switcher is on this computer, so loopback counts as one of its addresses here.
        // TSL_PREVIEW_ADDRESSES ("a,b", may be empty) stands in for this computer's network addresses,
        // so a run does not depend on the network this computer is on (the e2e config sets it).
        localAddresses: () => [...previewAddresses(), { id: "127.0.0.1", label: "127.0.0.1 · this computer" }],
        routeAddress: async (host) => (host === "127.0.0.1" ? "127.0.0.1" : null),
      },
);
let instance: ModuleInstance;
const startInstance = async () => {
  generation++;
  const context = {
    connectionEnabled: true,
    instanceId: "tsl-preview",
    runtimeDirectory,
    scope: { kind: "connection", workspaceId: "11111111-1111-4111-8111-111111111111", connectionId: "22222222-2222-4222-8222-222222222222" },
    settings: structuredClone(settings),
    services,
    modules: {
      discover: async () => [
        {
          peer: routerPeer,
          name: "Pretend router",
          available: true,
          actionsAllowed: true,
          data: [{ id: "router", label: "Router", version: 1, query: true }, ...(routerReportsRoutes ? [{ id: "routes", label: "Current routes", version: 1, query: true }] : [])],
          actions: [],
        },
        ...(withOldRouter ? [{ peer: oldRouterPeer, name: "Pretend older router", available: true, actionsAllowed: true, data: [{ id: "router", label: "Router", version: 1, query: true }], actions: [] }] : []),
      ],
      bindings: async () => [
        { id: ROUTER_BINDING, name: "Pretend router", consumer: { kind: "connection", connectionId: "22222222-2222-4222-8222-222222222222", moduleId: "hubble-tsl" }, target: routerPeer, allowActions: true },
        ...(withOldRouter ? [{ id: OLD_ROUTER_BINDING, name: "Pretend older router", consumer: { kind: "connection", connectionId: "22222222-2222-4222-8222-222222222222", moduleId: "hubble-tsl" }, target: oldRouterPeer, allowActions: true }] : []),
      ],
      publish: async () => undefined,
      subscribe: async (subscription: { id: string; target?: { connectionId?: string } }, listener: (event: unknown) => void) => {
        const old = subscription.target?.connectionId === oldRouterPeer.connectionId;
        if (subscription.id === "router" && old) setTimeout(() => listener({ kind: "data", provider: oldRouterPeer, generation: "old-run-1", observedAt: new Date().toISOString(), id: "router", version: 1, value: { ready: true } }), 10);
        else if (subscription.id === "router") {
          routerListener = listener;
          setTimeout(tellRouter, 10);
        } else if (subscription.id === "routes") {
          routesListener = listener;
          setTimeout(tellRoutes, 10);
        }
        return async () => {
          if (subscription.id === "router" && !old) routerListener = undefined;
          if (subscription.id === "routes") routesListener = undefined;
        };
      },
      query: async (_target: unknown, request: { id: string; input: { targets?: { destination: number; level: number }[] } }) => {
        if (request.id !== "routes") return null;
        return {
          ready: routerReady,
          revision: routesRevision,
          routes: (request.input.targets ?? []).map((target) => ({ ...target, source: routerReady ? (crosspoints.get(`${target.destination}:${target.level}`) ?? null) : null })),
        };
      },
      execute: async (target: { connectionId?: string }, action: string, input: { source: number; destination: number; level: number }) => {
        if (action !== "route") return { status: "failure", category: "invalid-config", message: "Unknown action" };
        if (!routerReady) return { status: "failure", category: "unavailable", message: "Router is offline" };
        routes.push({ at: Date.now(), ...input });
        // A real router reports the new crosspoint a moment after it makes it.
        const ignored = ignoreRoutes === true || (Array.isArray(ignoreRoutes) && ignoreRoutes.includes(input.destination));
        if (target.connectionId === routerPeer.connectionId && !ignored)
          setTimeout(() => {
            crosspoints.set(`${input.destination}:${input.level}`, input.source);
            tellRoutes();
          }, 30);
        return { status: "success", evidence: { kind: "submitted", summary: "pretend router" } };
      },
    },
    log: (trace: unknown) => logs.push(trace),
    publishState: (value: unknown) => (state = value),
    publishFeedback: () => undefined,
    publishEvent: () => undefined,
  } as unknown as ModuleContext;
  instance = module.createInstance(context);
  await instance.start();
};
await startInstance();

/** A saved setting: Hubble stops the run and starts the next with the new values, one restart at a time. */
let restarts: Promise<void> = Promise.resolve();
const restartWith = (values: Record<string, unknown>, between?: () => Promise<void>) => {
  const restart = restarts.then(async () => {
    Object.assign(settings, values);
    restartingNow = true;
    running.abort(new Error("Module is restarting"));
    running = new AbortController();
    try {
      await instance.dispose();
      await between?.();
      if (settingsDelayMs) await new Promise((resolve) => setTimeout(resolve, settingsDelayMs));
      await startInstance();
    } finally {
      restartingNow = false;
    }
  });
  restarts = restart.catch(() => undefined);
  return restart;
};

const manifest = JSON.parse(await readFile(path.resolve("dist/hubble-module.json"), "utf8"));
const section = manifest.pages[0].sections[0] as { commands: { id: string }[]; settings?: string[] };
const declared = new Set<string>(section.commands.map((command) => command.id));
const pagePath = "/api/module-pages/" + "a".repeat(43);
// Each address opened is one copy of the page, as each HubDash window is: its own frame and its
// own bridge to the one running module. Every copy hears of a restart by itself, as each HubDash
// window does: it sees the module's run change, waits until the module answers, then tells its page.
// An address ending in ?view=<part> is one part's own window, as the sidebar opens it.
const html = () => `<!doctype html><html lang="en"><meta charset="utf-8"><title>TSL Tally preview</title><style>html,body{margin:0;height:100%;overflow:hidden;background:#060606}iframe{display:block;width:100%;height:100dvh;border:0}</style><iframe title="TSL Tally" sandbox="allow-scripts" src="${pagePath}/ui/index.html"></iframe><script>
let port, told = ${generation};
const tell = (generation) => {
  if (typeof generation !== 'number' || generation === told) return;
  told = generation; window.__restarts = (window.__restarts || 0) + 1; port?.postMessage({ type: 'restarted' });
};
setInterval(async () => { try { const value = await (await fetch('/__generation')).json(); if (!value.restarting) tell(value.generation); } catch {} }, 150);
window.addEventListener('message', event => {
  const frame=document.querySelector('iframe');if(event.source!==frame.contentWindow||event.data?.type!=='hubble.module.frontend.ready.v1')return;
  window.__loads=(window.__loads||0)+1;port?.close();const channel=new MessageChannel();port=channel.port1;
  port.onmessage=async event=>{const message=event.data;try{const response=await fetch('/__rpc',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(message)});const value=await response.json();
    port.postMessage(value.error?{type:'error',id:message.id,message:value.error}:{type:'result',id:message.id,value:value.result});
    if(!value.restarting)tell(value.generation);}catch{port.postMessage({type:'error',id:message.id,message:'Preview bridge disconnected'});}};
  // ?view=routing opens the copy as a part's own window does: page.view is that part.
  const view=new URLSearchParams(location.search).get('view');
  port.start();frame.contentWindow.postMessage({type:'hubble.module.frontend.connect.v1',id:event.data.id,window:{view,canOpen:false}},'*',[channel.port2]);
});
// Where the page sits, as HubDash says it (hubble.module.page-layout.v1): it fills the window. ?layout= says otherwise.
const pageLayout=new URLSearchParams(location.search).get('layout')||'full-page';
window.addEventListener('message',event=>{if(event.source!==document.querySelector('iframe').contentWindow||event.data?.type!=='hubble.module.page-layout.v1')return;event.ports[0]?.postMessage({layout:pageLayout});event.ports[0]?.close();});
</script></html>`;
const types: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml" };
const server = createServer(async (request, response) => {
  const url = new URL(request.url!, "http://127.0.0.1");
  const send = (value: unknown, status = 200) => {
    response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    response.end(JSON.stringify(value));
  };
  const file = (body: Buffer, name: string) => {
    response.writeHead(200, { "Content-Type": types[path.extname(name)] ?? "application/octet-stream", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" });
    response.end(body);
  };
  try {
    if (request.method === "POST") {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const input = JSON.parse(Buffer.concat(chunks).toString() || "{}");
      if (url.pathname === "/__reset") {
        // Everything as it was when the preview started: what is saved, the pretend switcher's
        // devices, and a fresh run of the module with nothing remembered on this computer.
        releaseSaves?.();
        holdSaves = releaseSaves = undefined;
        failNextSave = failNextSettings = false;
        settingsDelayMs = 0;
        fake.release();
        fake.options = { chatter: true };
        fake.devices = realDevices();
        saved = startingSwitcher();
        routingSaved = startingRouting();
        routes.length = 0;
        routerReady = true;
        crosspoints = startingCrosspoints();
        ignoreRoutes = false;
        routerReportsRoutes = true;
        for (const key of Object.keys(counts) as (keyof typeof counts)[]) counts[key] = 0;
        for (const key of Object.keys(calls)) delete calls[key];
        for (const key of Object.keys(settings)) delete settings[key];
        await restartWith(startingSettings(), async () => {
          await rm(path.join(runtimeDirectory, "page-state.json"), { force: true });
          await rm(path.join(runtimeDirectory, "routing-following.json"), { force: true });
        });
        return send({ reset: true, generation });
      }
      if (url.pathname === "/__simulate") {
        // Hold, release or fail saves, and make the pretend switcher misbehave.
        if (input.holdSaves && !holdSaves) holdSaves = new Promise((resolve) => (releaseSaves = resolve));
        if (input.releaseSaves) {
          releaseSaves?.();
          holdSaves = releaseSaves = undefined;
        }
        if (input.failNextSave) failNextSave = true;
        if (input.failNextSettings) failNextSettings = true;
        if (typeof input.settingsDelayMs === "number") settingsDelayMs = input.settingsDelayMs;
        if (input.switcher) Object.assign(fake.options, input.switcher);
        if (input.holdSwitcher) fake.hold();
        if (Array.isArray(input.routingRows))
          // Cameras saved by something other than the page, as an import or a migration saves them.
          routingSaved = { ...routingSaved, revision: `rev-${++writes}`, value: { rows: input.routingRows } };
        if (input.switcherDocument && typeof input.switcherDocument === "object")
          // The switcher setup changed by something other than the page, such as an import.
          saved = { ...saved, revision: `rev-${++writes}`, value: { ...saved.value, ...input.switcherDocument } };
        if (typeof input.routerReady === "boolean") {
          routerReady = input.routerReady;
          tellRouter();
        }
        // The pretend router takes routes without making them, or makes them again.
        if (typeof input.ignoreRoutes === "boolean" || Array.isArray(input.ignoreRoutes)) ignoreRoutes = input.ignoreRoutes;
        // An older router module that shares no routes (TSL learns it on its next look, within 1 s).
        if (typeof input.routerReportsRoutes === "boolean") routerReportsRoutes = input.routerReportsRoutes;
        // Someone else changes an output at the router: { destination, level, source }, or many.
        for (const change of [input.setRoute ?? [], input.setRoutes ?? []].flat() as { destination: number; level?: number; source: number | null }[]) {
          if (change.source === null) crosspoints.delete(`${change.destination}:${change.level ?? 1}`);
          else crosspoints.set(`${change.destination}:${change.level ?? 1}`, change.source);
        }
        if (input.setRoute || input.setRoutes) tellRoutes();
        if (input.releaseSwitcher) fake.release();
        if (input.settings) {
          // A save made somewhere else, such as Module Connections. Every open copy hears of the
          // restart the way it hears of its own: its window sees the module's run change.
          await restartWith(input.settings);
        }
        return send({ updated: true });
      }
      if (url.pathname !== "/__rpc") return send({ error: "Unknown preview route" }, 404);
      if (input.operation === "state") return send({ result: state, generation });
      if (input.operation === "settings") {
        // Hubble accepts only the settings the section declares, refuses the rest whole, then restarts the module.
        if (Object.keys(input.values).some((id) => !(section.settings ?? []).includes(id))) return send({ error: "This page did not declare that setting" });
        if (failNextSettings) {
          failNextSettings = false;
          return send({ error: "The workspace refused this save." });
        }
        counts.settingsSaves++;
        // A value that is already saved changes nothing, and Hubble doesn't restart the module for it.
        if (Object.entries(input.values).every(([id, value]) => JSON.stringify(settings[id]) === JSON.stringify(value))) return send({ result: null, generation });
        await restartWith(input.values);
        return send({ result: null, generation });
      }
      // Hubble passes a page only the commands its manifest declares, and so does the preview.
      if (!declared.has(input.commandId)) return send({ error: `Module page command is not declared: ${input.commandId}` });
      calls[input.commandId] = (calls[input.commandId] ?? 0) + 1;
      if (restartingNow) return send({ error: "Module is restarting", restarting: true });
      const abort = new AbortController();
      response.on("close", () => abort.abort());
      const run = running.signal;
      const stopped = () => abort.abort();
      run.addEventListener("abort", stopped, { once: true });
      const serving = instance;
      const servedBy = generation;
      commands++;
      try {
        const result = await serving.call!(`page.${PAGE_ID}`, { sectionId: PAGE_SECTION_ID, commandId: input.commandId, value: input.value ?? null } as never, { signal: abort.signal, log: () => undefined } as never);
        return send({ result, generation: servedBy });
      } catch (error) {
        if (run.aborted) return send({ error: "Module is restarting", restarting: true });
        if (abort.signal.aborted) return void response.end();
        return send({ error: error instanceof Error ? error.message : "Preview request failed", generation: servedBy });
      } finally {
        commands--;
        run.removeEventListener("abort", stopped);
      }
    }
    if (url.pathname === "/") {
      response.writeHead(200, { "Content-Type": "text/html" });
      return void response.end(html());
    }
    if (url.pathname === "/__generation") return send({ generation, restarting: restartingNow });
    if (url.pathname === "/__inspect")
      return send({ settings, generation, counts, calls, routing: routingSaved.value, routingRevision: routingSaved.revision, routes, crosspoints: Object.fromEntries(crosspoints), document: saved.value, revision: saved.revision, switcher: { port: fake.port, devices: fake.devices, writes: fake.writes, form: fake.form, connections: fake.openConnections }, logs: logs.slice(-40), state, declaredSettings: [...PAGE_SETTINGS] });
    if (url.pathname.startsWith("/api/module-controls/")) {
      const name = path.basename(url.pathname);
      const served = /^(spreadsheet|controls|slider|workbook-tools)-v1\.js$|^theme-v1\.css$/u.test(name) ? `module-${name}` : name;
      return file(await readFile(path.join(assets, served)), name);
    }
    if (url.pathname.startsWith(`${pagePath}/ui/`)) {
      const name = path.basename(url.pathname);
      return file(await readFile(path.resolve("dist/ui", name)), name);
    }
    response.writeHead(404).end();
  } catch {
    if (!response.headersSent) send({ error: "Preview request failed" }, 500);
    else response.end();
  }
});
server.listen(port, "127.0.0.1", () => console.log(`TSL Tally preview on http://127.0.0.1:${port} (${realSwitcher ? `REAL switcher ${realSwitcher}` : `pretend switcher on 127.0.0.1:${fake.port}`})`));
const stop = async () => {
  await instance.dispose();
  await fake.stop();
  server.close();
  process.exit(0);
};
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());
