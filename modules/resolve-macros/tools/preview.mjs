// Runs the built Resolve page outside Hubble, for checks in a browser. No Resolve and no helper
// is contacted: the page's commands are answered here from a made-up project.
//   node ../../scripts/modules.mjs build resolve-macros   (from this folder: pnpm build)
//   RESOLVE_RENDERER_ASSETS=<Hubble's renderer assets> RESOLVE_PREVIEW_PORT=<free port> node tools/preview.mjs
// The page sits in the same kind of sandboxed frame Hubble gives it, and Hubble's shared files
// (theme-v1.css, controls-v1.js) are read, unchanged, from RESOLVE_RENDERER_ASSETS.
// POST /__simulate takes { holdSaves, releaseSaves, failNextSave, offline, online, run: "done" |
// "waiting" | "error", slow: <ms a run or a read takes>, reset }; GET /__inspect shows what is saved.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

const assets =
  process.env.RESOLVE_RENDERER_ASSETS ||
  "/Applications/Hubble.app/Contents/Library/HubbleAgent/renderer/main_window/assets";
const port = Number(process.env.RESOLVE_PREVIEW_PORT || 43293);
const here = path.dirname(new URL(import.meta.url).pathname);
const dist = path.resolve(here, "../dist");

const seeded = () => [
  {
    id: "a".repeat(32),
    name: "Day look",
    steps: [
      { kind: "switch", node: "Balance", index: 1, level: "auto", group: "", layer: 1, mode: "toggle" },
      { kind: "lut", node: "Look", index: 0, level: "auto", group: "", layer: 1, lut: "", nodeOn: false },
      { kind: "group", clips: "current", clipName: "", track: 1, group: "Day", create: false },
    ],
  },
  { id: "b".repeat(32), name: "Night look", steps: [] },
];
let macros = seeded();
let revision = 1;
let writes = 0;
let last = { status: "idle" };
let holdSaves;
let releaseSaves;
let failNextSave = false;
let offline = false;
let runAs = "done";
let slow = 400;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const rows = {
  nodes: [
    { node: "Balance", index: 1, level: "clip", layer: 1 },
    { node: "Look", index: 2, level: "clip", layer: 2 },
    { node: "Look", index: 1, level: "timeline" },
  ],
  luts: [
    { lut: "/Library/LUTs/Show/Rec709.cube", label: "Show/Rec709" },
    { lut: "/Library/LUTs/Show/P3 D65.cube", label: "Show/P3 D65" },
  ],
  groups: [{ group: "Day", detail: true }, { group: "Night" }],
  timelines: [{ timelineName: "Reel 1" }, { timelineName: "Reel 2" }],
  stills: [{ still: "Hero look", family: "Gallery", album: "Stills 1" }],
  albums: [
    { family: "Gallery", album: "Stills 1", albumIndex: 1 },
    { family: "PowerGrade", album: "PowerGrade 1", albumIndex: 1 },
  ],
  albumStills: [
    { position: 1, label: "Hero look", still: "Hero look" },
    { position: 2, label: "1.2.1", still: "" },
  ],
};

async function discover(input) {
  if (offline) throw new Error("Resolve isn’t running on this Mac.");
  if (input.what === "context")
    return { project: "Preview project", timeline: "Reel 1", clip: "A001_C003", clipLayers: 2, group: "Day" };
  if (input.what === "settingsNow") {
    await wait(slow);
    return { width: 3840, height: 2160, extras: { colorScienceMode: "davinciYRGB" } };
  }
  const search = String(input.search ?? "").toLowerCase();
  const found = (rows[input.what] ?? []).filter((row) => JSON.stringify(row).toLowerCase().includes(search));
  return { rows: found };
}

function run(macro) {
  const total = macro.steps.length;
  const base = { id: "run-" + Date.now(), macroId: macro.id, name: macro.name, total };
  if (runAs === "waiting")
    return { ...base, status: "waiting", completed: 1, message: "Step 2 of " + total + " · Add the node, then continue.", confirmation: "Continue", results: ["Balance switched"] };
  if (runAs === "error")
    return { ...base, status: "error", completed: 1, message: "Step 2 of " + total + " · No node named “Look” on this clip.", results: ["Balance switched"] };
  return { ...base, status: "done", completed: total, message: "Ran all " + total + " steps.", results: macro.steps.map((step, i) => "Step " + (i + 1) + ": " + step.kind) };
}

async function command(id, input) {
  if (id === "read") return { macros, revision: "rev-" + revision };
  if (id === "discover") return discover(input);
  if (id === "clipLayers") return { graph: "Clip - IDT", active: "IDT", available: ["IDT", "ADJ"], layers: ["IDT", "ADJ"] };
  if (id === "status") return last;
  if (id === "run") {
    const macro = macros.find((item) => item.id === input.id);
    if (!macro) throw new Error("That macro is not saved yet.");
    await wait(slow);
    return (last = run(macro));
  }
  if (id === "resume") {
    await wait(slow);
    return (last = { ...last, status: "done", completed: last.total, message: "Ran all " + last.total + " steps." });
  }
  if (id === "cancel") {
    await wait(slow);
    return (last = { ...last, status: "cancelled" });
  }
  if (id !== "save" && id !== "delete") throw new Error("Unknown editor command.");
  await holdSaves;
  if (failNextSave) {
    failNextSave = false;
    throw new Error("The workspace refused this save.");
  }
  if (id === "delete") macros = macros.filter((item) => item.id !== input.id);
  else {
    const at = macros.findIndex((item) => item.id === input.macro.id);
    if (at >= 0) macros[at] = input.macro;
    else {
      const before = macros.findIndex((item) => item.id === input.before);
      macros.splice(before < 0 ? macros.length : before, 0, input.macro);
    }
  }
  writes++;
  return { macros, revision: "rev-" + ++revision };
}

const pagePath = "/api/module-pages/" + "c".repeat(43);
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Resolve preview</title><style>html,body{margin:0;height:100%;overflow:hidden;background:#141414}iframe{display:block;width:100%;height:100dvh;border:0}</style><iframe title="Resolve" sandbox="allow-scripts" src="${pagePath}/ui/index.html"></iframe><script>
const ports=new Map();
window.addEventListener('message', event => {
  const frame=[...document.querySelectorAll('iframe')].find(item=>item.contentWindow===event.source);if(!frame||event.data?.type!=='hubble.module.frontend.ready.v1')return;
  ports.get(frame)?.close();const channel=new MessageChannel();const port=channel.port1;ports.set(frame,port);
  port.onmessage=async event=>{const message=event.data;try{const response=await fetch('/__rpc',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(message)});const value=await response.json();port.postMessage(value.error?{type:'error',id:message.id,message:value.error}:{type:'result',id:message.id,value:value.result});}catch{port.postMessage({type:'error',id:message.id,message:'Preview bridge disconnected'});}};
  port.start();frame.contentWindow.postMessage({type:'hubble.module.frontend.connect.v1',id:event.data.id},'*',[channel.port2]);shown=''; // The page is sent the state at once, as Hubble sends it with the connection.
});
// Where the page sits, as HubDash says it (hubble.module.page-layout.v1): ?layout= says otherwise.
const pageLayout=new URLSearchParams(location.search).get('layout')||'full-page';
window.addEventListener('message',event=>{const frame=[...document.querySelectorAll('iframe')].find(item=>item.contentWindow===event.source);if(!frame||event.data?.type!=='hubble.module.page-layout.v1')return;event.ports[0]?.postMessage({layout:pageLayout});event.ports[0]?.close();});
let shown='';setInterval(async()=>{try{const text=await (await fetch('/__state')).text();if(text===shown)return;shown=text;const value=JSON.parse(text);for(const port of ports.values())port.postMessage({type:'state',value});}catch{}},100);
</script></html>`;
const types = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png" };
const state = () => ({ status: "ready", message: null, values: { revision: "rev-" + revision, last } });

const server = createServer(async (request, response) => {
  const url = new URL(request.url, "http://127.0.0.1");
  const send = (value, status = 200) => {
    response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    response.end(JSON.stringify(value));
  };
  const file = (body, name) => {
    response.writeHead(200, { "Content-Type": types[path.extname(name)] ?? "application/octet-stream", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" });
    response.end(body);
  };
  try {
    if (request.method === "POST") {
      const chunks = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const input = JSON.parse(Buffer.concat(chunks).toString() || "{}");
      if (url.pathname === "/__simulate") {
        if (input.holdSaves && !holdSaves) holdSaves = new Promise((resolve) => (releaseSaves = resolve));
        if (input.releaseSaves) {
          releaseSaves?.();
          holdSaves = releaseSaves = undefined;
        }
        if (input.failNextSave) failNextSave = true;
        if (input.offline) offline = true;
        if (input.online) offline = false;
        if (input.run) runAs = input.run;
        if (typeof input.slow === "number") slow = input.slow;
        if (input.reset) {
          macros = seeded();
          revision++;
          last = { status: "idle" };
          offline = false;
          runAs = "done";
          slow = 400;
        }
        return send({ updated: true });
      }
      if (url.pathname !== "/__rpc") return send({ error: "Unknown preview route" }, 404);
      if (input.operation === "state") return send({ result: state() });
      try {
        return send({ result: await command(input.commandId, input.value ?? {}) });
      } catch (error) {
        return send({ error: error instanceof Error ? error.message : "Preview request failed" });
      }
    }
    if (url.pathname === "/") {
      response.writeHead(200, { "Content-Type": "text/html" });
      return void response.end(html);
    }
    if (url.pathname === "/__inspect") return send({ macros, revision, writes, last });
    if (url.pathname === "/__state") return send(state());
    if (url.pathname.startsWith("/api/module-controls/")) {
      const name = path.basename(url.pathname);
      const served = /^(spreadsheet|controls|slider|workbook-tools)-v1\.js$|^theme-v1\.css$/u.test(name) ? `module-${name}` : name;
      return file(await readFile(path.join(assets, served)), name);
    }
    if (url.pathname.startsWith(`${pagePath}/ui/`)) {
      const name = path.basename(url.pathname);
      return file(await readFile(path.join(dist, "ui", name)), name);
    }
    response.writeHead(404).end();
  } catch {
    if (!response.headersSent) send({ error: "Preview request failed" }, 500);
    else response.end();
  }
});
server.listen(port, "127.0.0.1", () => console.log(`Resolve preview on http://127.0.0.1:${port}`));
const stop = () => {
  server.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
