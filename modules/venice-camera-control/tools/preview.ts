// Runs the real page and the real worker code in a browser, against fake VENICE cameras on this computer.
//   node --import tsx tools/preview.ts
// HUBBLE_RENDERER_ASSETS=<folder> is where Hubble's shared controls and stylesheet are read from (the installed app's by
// default). PORT is the port the page is served on. PREVIEW_CAMERAS=<n> is how many fake cameras answer (default 2); one
// more camera is in the plan with an address nothing listens on, so the page has an offline camera to show.
// PREVIEW_EMPTY=1 starts with no cameras. POST /fixture/fail-next-save makes the next document write fail, as a workspace that
// refuses a save does. POST /fixture/hold-saves keeps every document write waiting until POST /fixture/release-saves, as a
// slow workspace does. PREVIEW_ROLE_PRESET=1 starts with one role preset, "A Cam", beside Base. Nothing here reaches a real
// camera, and no ping is sent.
import http from 'node:http';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { createBackend } from '../src/backend.js';
import { defaultDocument, fields } from '../src/model.js';
import { defaultPresetDocument } from '../src/presets-model.js';
import { absentCameraHost, fakeCamera } from '../test/fake-camera.js';

const root = path.resolve(import.meta.dirname, '..');
const assets = process.env.HUBBLE_RENDERER_ASSETS ?? '/Applications/Hubble.app/Contents/Library/HubbleAgent/renderer/main_window/assets';
const port = Number(process.env.PORT ?? 43975);
const token = 'v'.repeat(43), prefix = '/api/module-pages/' + token + '/ui/';
const property = (name: string) => fields.find(field => field.property === name)!.property;
const cameras = await Promise.all(Array.from({ length: Number(process.env.PREVIEW_CAMERAS ?? 2) }, (_, index) => fakeCamera({ values: { [property('P.System.Menu.ClipnamingCameraid')]: String(65 + index), [property('P.System.Menu.ClipnamingReelNum')]: String(index + 1) } })));
const offlineHost = await absentCameraHost();
// Stands in for Hubble's document store: each document has a revision, and a write against an old one is refused.
const plan = defaultDocument();
if (process.env.PREVIEW_EMPTY !== '1') plan.cameras = [
  ...cameras.map((camera, index) => ({ id: 'cam-' + (index + 1), values: { 'camera-name': 'Camera ' + (index + 1), 'camera-host': camera.host, 'camera-username': 'operator', 'camera-password': 'fixture-password' } })),
  { id: 'cam-offline', values: { 'camera-name': 'Camera ' + (cameras.length + 1), 'camera-host': offlineHost, 'camera-username': 'operator', 'camera-password': 'fixture-password' } },
];
const presetsDocument = defaultPresetDocument();
if (process.env.PREVIEW_ROLE_PRESET === '1') presetsDocument.presets.push({ id: 'preset-a-cam', name: 'A Cam', values: {} });
const stored = new Map<string, { revision: number; value: unknown }>([['camera-plan', { revision: 1, value: plan }], ['camera-presets', { revision: 1, value: presetsDocument }]]);
const record = (id: string) => ({ id, version: 1, revision: String(stored.get(id)!.revision), value: stored.get(id)!.value });
let failNextSave = false;
let heldSaves: Promise<void> | undefined, releaseSaves: (() => void) | undefined;
const services = { async request(_service: string, _version: number, input: { method: string; id: string; expectedRevision?: string; value?: unknown }, signal?: AbortSignal) {
  if (!stored.has(input.id)) throw Error('Unknown document ' + input.id);
  if (input.method === 'watch') return await new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(Error('cancelled')), { once: true }));
  if (input.method === 'write') {
    await heldSaves;
    if (failNextSave) { failNextSave = false; throw Error('The workspace refused this save.'); }
    if (input.expectedRevision !== String(stored.get(input.id)!.revision)) return { status: 'conflict', document: record(input.id) };
    stored.set(input.id, { revision: stored.get(input.id)!.revision + 1, value: input.value });
  }
  return { status: 'document', document: record(input.id) };
} };
let published: unknown;
// The fake cameras answer the worker's ping and the absent one does not: no ping leaves this computer.
const answers = new Set(cameras.map(camera => camera.host.split(':')[0] + ':' + camera.host.split(':')[1]));
const backend = createBackend({ services, connectionEnabled: true, settings: {}, log() {}, publishFeedback() {}, publishEvent() {}, publishState(value: unknown) { published = value; } } as never,
  async host => cameras.some(camera => camera.host === host || camera.host.startsWith(String(host))) || answers.has(String(host)) ? 'answered' : 'silent' as never);
await backend.start?.();
const lifetime = new AbortController();
// The page is in a sandboxed frame at the address Hubble serves a module page from, with its own channel to the worker.
// HubDash keeps each sheet's zoom for a module page (Hubble's module-pages/module-sheet-zoom.ts): the frame asks for it by
// message and tells it each new zoom. The wrapper answers the same way from its own storage, so a reload opens each sheet
// at the zoom it was left at, as in HubDash.
const zoomKeeper = 'addEventListener("message",event=>{const d=event.data;if(!d||d.type!=="hubble.module.spreadsheet.zoom.v1"||![...document.querySelectorAll("iframe")].some(f=>f.contentWindow===event.source))return;const key="hubble.module-sheet-zoom.v1";let all={};try{all=JSON.parse(localStorage.getItem(key)||"{}")||{};}catch{}if(d.read===true){const port=event.ports[0];if(port){port.postMessage({zooms:all});port.close();}return;}if(typeof d.sheet!=="string"||typeof d.ratio!=="number"||!Number.isFinite(d.ratio))return;if(Math.abs(d.ratio-1)<=0.001)delete all[d.sheet];else all[d.sheet]=d.ratio;try{localStorage.setItem(key,JSON.stringify(all));}catch{}});';
const wrapper = '<!doctype html><html><head><title>Camera Control preview</title><style>html,body{margin:0;height:100%;background:#111;overflow:hidden}iframe{border:0;width:100%;height:100%}</style></head><body><iframe sandbox="allow-scripts" title="Camera Control" src="' + prefix + 'index.html' + (process.env.PREVIEW_VIEW ? '?view=' + encodeURIComponent(process.env.PREVIEW_VIEW) : '') + '"></iframe>' +
  '<script>' + zoomKeeper + 'const frame=document.querySelector("iframe");addEventListener("message",event=>{if(event.source!==frame.contentWindow||event.data?.type!=="hubble.module.frontend.ready.v1")return;const channel=new MessageChannel();channel.port1.onmessage=async(event)=>{const r=event.data;try{const response=await fetch("/fixture/call",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(r)});const value=await response.json();channel.port1.postMessage(value.error?{type:"error",id:r.id,message:value.error}:{type:"result",id:r.id,value:value.result});}catch(error){channel.port1.postMessage({type:"error",id:r.id,message:String(error)});}};channel.port1.start();' +
  'setInterval(async()=>{const r=await fetch("/fixture/live");channel.port1.postMessage({type:"state",value:await r.json()});},3000);frame.contentWindow.postMessage({type:"hubble.module.frontend.connect.v1",id:event.data.id},"*",[channel.port2]);});</script></body></html>';
async function body(request: http.IncomingMessage) { let text = ''; for await (const chunk of request) { text += chunk; if (text.length > 1048576) throw Error('Payload too large'); } return text ? JSON.parse(text) : {}; }
function json(response: http.ServerResponse, status: number, value: unknown) { response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); response.end(JSON.stringify(value)); }
const served: Record<string, string> = { 'spreadsheet-v1.js': 'module-spreadsheet-v1.js', 'workbook-tools-v1.js': 'module-workbook-tools-v1.js', 'slider-v1.js': 'module-slider-v1.js', 'controls-v1.js': 'module-controls-v1.js', 'theme-v1.css': 'module-theme-v1.css' };
const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url!, 'http://127.0.0.1');
    if (url.pathname === '/favicon.ico') { response.writeHead(204); response.end(); return; }
    if (url.pathname === '/fixture/live') { json(response, 200, published ?? {}); return; }
    if (url.pathname === '/fixture/state') { json(response, 200, { plan: stored.get('camera-plan')!.value, presets: stored.get('camera-presets')!.value, published, cameras: cameras.map(camera => ({ host: camera.host, values: camera.values, writes: camera.writes })) }); return; }
    if (url.pathname === '/fixture/fail-next-save') { failNextSave = true; json(response, 200, { ok: true }); return; }
    if (url.pathname === '/fixture/hold-saves') { heldSaves ??= new Promise(resolve => { releaseSaves = resolve; }); json(response, 200, { ok: true }); return; }
    if (url.pathname === '/fixture/release-saves') { releaseSaves?.(); heldSaves = releaseSaves = undefined; json(response, 200, { ok: true }); return; }
    // A camera starts or stops rolling, as its tally would: POST {"camera":0,"recording":true}.
    if (url.pathname === '/fixture/notify') { const input = await body(request); cameras[Number(input.camera ?? 0)]?.notify(input.changes ?? {}); json(response, 200, { ok: true }); return; }
    if (url.pathname === '/fixture/call') {
      const input = await body(request);
      try {
        if (input.operation === 'state') { json(response, 200, { result: published ?? {} }); return; }
        json(response, 200, { result: await backend.call!('page.cameras', { sectionId: 'frontend', commandId: input.commandId, value: input.value } as never, { signal: lifetime.signal } as never) });
      } catch (error) { json(response, 200, { error: error instanceof Error ? error.message : String(error) }); }
      return;
    }
    if (url.pathname === '/' || url.pathname === '/preview') { response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }); response.end(wrapper); return; }
    let file: string | undefined;
    if (url.pathname.startsWith(prefix)) file = path.join(root, 'dist/ui', path.basename(url.pathname));
    const shared = served[url.pathname.replace('/api/module-controls/', '')];
    if (url.pathname.startsWith('/api/module-controls/') && shared) file = path.join(assets, shared);
    if (!file) { response.writeHead(404); response.end('Not found'); return; }
    const bytes = await readFile(file);
    response.writeHead(200, { 'Content-Type': file.endsWith('.css') ? 'text/css' : file.endsWith('.html') ? 'text/html' : file.endsWith('.svg') ? 'image/svg+xml' : 'text/javascript', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }); response.end(bytes);
  } catch (error) { json(response, 500, { error: error instanceof Error ? error.message : String(error) }); }
});
server.listen(port, '127.0.0.1', () => console.log('Camera Control preview http://127.0.0.1:' + port + ' with fake cameras at ' + cameras.map(camera => camera.host).join(', ') + ' and nothing at ' + offlineHost));
const stop = () => { lifetime.abort(); server.close(); void backend.dispose?.(); for (const camera of cameras) void camera.close(); setTimeout(() => process.exit(0), 300); };
process.on('SIGTERM', stop); process.on('SIGINT', stop);
