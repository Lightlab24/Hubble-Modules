// Runs the built message list outside Hubble, for checks in a browser. No broker is contacted
// and nothing is captured: the list is fed made-up messages.
//   pnpm build
//   MQTT_RENDERER_ASSETS=<Hubble's renderer assets> MQTT_PREVIEW_PORT=<free port> node tools/preview.mjs
// The list sits in the same kind of sandboxed frame Hubble gives it, and Hubble's shared files
// are read, unchanged, from MQTT_RENDERER_ASSETS.
// POST /__simulate takes { add: <how many messages arrive>, clear, broken } (broken publishes a
// state the page cannot read); MQTT_PREVIEW_OFFLINE=1 never answers the page, as when Hubble is away.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

const assets =
  process.env.MQTT_RENDERER_ASSETS ||
  "/Applications/Hubble.app/Contents/Library/HubbleAgent/renderer/main_window/assets";
const port = Number(process.env.MQTT_PREVIEW_PORT || 43294);
const here = path.dirname(new URL(import.meta.url).pathname);
const dist = path.resolve(here, "../dist");

let rows = [];
let next = 1;
let broken = false;
function add(count) {
  for (let i = 0; i < count; i++) {
    const id = next++;
    rows.unshift({
      id: String(id),
      values: {
        timestamp: new Date(Date.UTC(2026, 0, 1, 12, 0, id)).toISOString(),
        delivery: "QoS " + (id % 3),
        encoding: "utf8",
        topic: "site/stage/camera-" + (id % 4) + "/gain",
        payload: JSON.stringify(
          {
            gain: id * 3,
            unit: "dB",
            note:
              id % 5
                ? undefined
                : "a longer payload that runs on, to show that a message wraps and is never cut",
          },
          null,
          id % 2 ? 0 : 2,
        ),
      },
    });
  }
  rows = rows.slice(0, 100);
}
let observedAt = new Date().toISOString();
const state = () => ({
  phase: "ready",
  message: null,
  observedAt,
  values: { messagesView: broken ? "not a list" : rows },
});

const pagePath = "/api/module-pages/" + "d".repeat(43);
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>MQTT Capture preview</title><style>html,body{margin:0;height:100%;overflow:hidden;background:#141414}iframe{display:block;width:100%;height:100dvh;border:0}</style><iframe title="MQTT messages" sandbox="allow-scripts" src="${pagePath}/ui/index.html"></iframe><script>
const ports=new Map();
window.addEventListener('message', event => {
  const frame=[...document.querySelectorAll('iframe')].find(item=>item.contentWindow===event.source);if(!frame||event.data?.type!=='hubble.module.frontend.ready.v1')return;
  ports.get(frame)?.close();const channel=new MessageChannel();const port=channel.port1;ports.set(frame,port);
  port.onmessage=async event=>{const message=event.data;try{const response=await fetch('/__rpc',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(message)});const value=await response.json();port.postMessage(value.error?{type:'error',id:message.id,message:value.error}:{type:'result',id:message.id,value:value.result});}catch{port.postMessage({type:'error',id:message.id,message:'Preview bridge disconnected'});}};
  port.start();frame.contentWindow.postMessage({type:'hubble.module.frontend.connect.v1',id:event.data.id},'*',[channel.port2]);shown=''; // The page is sent the state at once, as Hubble sends it with the connection.
});
// Where the page sits, as HubDash says it (hubble.module.page-layout.v1): ?layout= says otherwise.
const pageLayout=new URLSearchParams(location.search).get('layout')||'sections';
window.addEventListener('message',event=>{const frame=[...document.querySelectorAll('iframe')].find(item=>item.contentWindow===event.source);if(!frame||event.data?.type!=='hubble.module.page-layout.v1')return;event.ports[0]?.postMessage({layout:pageLayout});event.ports[0]?.close();});
let shown='';setInterval(async()=>{try{const text=await (await fetch('/__state')).text();if(text===shown)return;shown=text;const value=JSON.parse(text);for(const port of ports.values())port.postMessage({type:'state',value});}catch{}},100);
</script></html>`;
const types = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".html": "text/html",
};
const server = createServer(async (request, response) => {
  const url = new URL(request.url, "http://127.0.0.1");
  const send = (value, status = 200) => {
    response.writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    response.end(JSON.stringify(value));
  };
  const file = (body, name) => {
    response.writeHead(200, {
      "Content-Type": types[path.extname(name)] ?? "application/octet-stream",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
    });
    response.end(body);
  };
  try {
    if (request.method === "POST") {
      const chunks = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const input = JSON.parse(Buffer.concat(chunks).toString() || "{}");
      if (url.pathname === "/__simulate") {
        if (input.clear) rows = [];
        if (typeof input.add === "number") add(input.add);
        if ("broken" in input) broken = Boolean(input.broken);
        observedAt = new Date().toISOString();
        return send({ updated: true, count: rows.length });
      }
      if (url.pathname !== "/__rpc")
        return send({ error: "Unknown preview route" }, 404);
      if (input.operation === "state") return send({ result: state() });
      return send({ error: "The message list has no commands." });
    }
    if (url.pathname === "/") {
      response.writeHead(200, { "Content-Type": "text/html" });
      return void response.end(
        process.env.MQTT_PREVIEW_OFFLINE
          ? html.replace("hubble.module.frontend.ready.v1", "never")
          : html,
      );
    }
    if (url.pathname === "/__state") return send(state());
    if (url.pathname.startsWith("/api/module-controls/")) {
      const name = path.basename(url.pathname);
      const served =
        /^(spreadsheet|controls|slider|workbook-tools)-v1\.js$|^theme-v1\.css$/u.test(
          name,
        )
          ? `module-${name}`
          : name;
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
server.listen(port, "127.0.0.1", () =>
  console.log(`MQTT Capture preview on http://127.0.0.1:${port}`),
);
const stop = () => {
  server.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
