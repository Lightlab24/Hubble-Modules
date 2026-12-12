// A preview of the Matrix view alone, on simulated routers: nothing is sent to equipment and no
// Hubble or agent runs. It bundles fixture.tsx and serves it in a sandboxed frame as Hubble does,
// with Hubble's page assets (a built Hubble's page kit) under /api/module-controls/.
//
//   MATRIX_PREVIEW_PORT=<free port> ROUTER_RENDERER_ASSETS=<assets> \
//     node_modules/.bin/tsx packages/router-runtime/tools/matrix-preview/matrix-preview.mts
//
// Open /?router=ultrix|kumo|big&state=ready|some|failed|reconnecting[&closed=1][&auto=1]
// [&subject=salvo]. The assets folder holds module-theme-v1.css, module-controls-v1.js,
// module-spreadsheet-v1.js and the rest, from a Hubble with module-page-kit-v1.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";

const assets = process.env.ROUTER_RENDERER_ASSETS;
if (!assets) throw new Error("Set ROUTER_RENDERER_ASSETS to a built Hubble's page kit assets");
const port = Number(process.env.MATRIX_PREVIEW_PORT ?? 0);
const here = import.meta.dirname;

const bundle = async (): Promise<Map<string, Buffer>> => {
  const result = await build({
    entryPoints: { app: path.join(here, "fixture.tsx") },
    absWorkingDir: path.resolve(here, "../.."),
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: "chrome130",
    jsx: "automatic",
    outdir: "/out",
    loader: { ".svg": "file" },
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "warning",
  });
  return new Map(result.outputFiles.map((file) => [path.basename(file.path), Buffer.from(file.contents)]));
};
let files = await bundle();

const page = `<!doctype html><html lang="en"><head><meta charset="UTF-8"><title>Matrix preview</title>
<link rel="stylesheet" href="/api/module-controls/theme-v1.css"><link rel="stylesheet" href="app.css">
<style>html,body,#root{height:100%;margin:0}
.matrix-fixture{display:flex;flex-direction:column;height:100%;overflow-y:auto;scroll-padding-bottom:var(--fixture-last-line,48px)}
.matrix-fixture>header{flex:none}.matrix-fixture-body{display:grid;flex:1 0 auto;min-height:min-content}
.matrix-fixture-last-line{flex:none;position:sticky;bottom:0;z-index:2}</style>
</head><body><div id="root"></div><script type="module" src="app.js"></script></body></html>`;

// Hubble's side: the sandboxed frame, and the zoom it keeps for each sheet.
const host = (search: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Matrix preview</title>
<style>html,body{margin:0;height:100%;overflow:hidden;background:#141414}iframe{display:block;width:100%;height:100dvh;border:0}</style>
<iframe title="page" sandbox="allow-scripts" src="/api/module-pages/${"a".repeat(43)}/ui/index.html${search}"></iframe><script>
const zoomKey = 'matrix-preview.sheet-zoom';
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
</script></html>`;

const types: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml" };
const ASSET = /^(?:spreadsheet|controls|slider|workbook-tools)-v1\.js$|^theme-v1\.css$/u;

const server = createServer(async (request, response) => {
  const url = new URL(request.url!, "http://127.0.0.1");
  const send = (body: Buffer | string, name: string) => {
    response.writeHead(200, {
      "Content-Type": types[path.extname(name)] ?? "application/octet-stream",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
    });
    response.end(body);
  };
  try {
    if (url.pathname === "/") return send(host(url.search), "index.html");
    if (url.pathname === "/__rebuild") {
      files = await bundle();
      return send("rebuilt", "x.html");
    }
    if (url.pathname.startsWith("/api/module-controls/")) {
      const name = path.basename(url.pathname);
      return send(await readFile(path.join(assets, ASSET.test(name) ? `module-${name}` : name)), name);
    }
    if (url.pathname.includes("/ui/")) {
      const name = path.basename(url.pathname);
      if (name === "index.html") return send(page, name);
      const file = files.get(name);
      if (file !== undefined) return send(file, name);
    }
    response.writeHead(404).end();
  } catch (error) {
    response.writeHead(500).end(String(error));
  }
});
server.listen(port, "127.0.0.1", () => {
  const address = server.address();
  console.log(`Matrix preview on http://127.0.0.1:${typeof address === "object" && address ? address.port : port}/`);
});
const stop = () => {
  server.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
