import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer, type WebSocket } from 'ws';
import { defaultReadPage, defaultUpload, defaultWatch, type FirmwareReach } from '../src/firmware.js';

// A stand-in for a RIO's or RCP's System Update page that speaks the same HTTP and WebSocket traffic the real capture
// showed: version.html for identity, a multipart POST to /upload that answers "Ok, …", and step messages on /ws.
// RCP 1 (CY-RCP-76-108) serves the same page as a RIO: `HW: cy-rcp`, its rootfs, its boot id and its CyanOS version.
// The upload is read as it streams, so a whole 200 MB file is never held in memory.

export interface FakeUpdateUpload { bytes: number; sha256: string; contentLength: number; fileName: string }

export interface FakeUpdatePageOptions {
  hardware?: string;
  /** The version it runs before the install, and the one it comes back on. */
  version?: string;
  installs?: string;
  /** Answers the upload with an error, as a device that refuses the file. */
  reject?: boolean;
  /** Time between the install's progress messages, so a page can be seen to follow them. */
  stepMs?: number;
}

export interface FakeUpdatePage {
  address: string;
  port: number;
  uploads: FakeUpdateUpload[];
  readonly requests: number;
  readonly installed: boolean;
  close(): Promise<void>;
}

export async function fakeUpdatePage(options: FakeUpdatePageOptions = {}): Promise<FakeUpdatePage> {
  const hardware = options.hardware ?? 'cy-rio-rev2', before = options.version ?? '26.9.1', after = options.installs ?? '26.11.1rc4';
  const stepMs = options.stepMs ?? 0;
  let installed = false;
  const uploads: FakeUpdateUpload[] = [];
  let requests = 0;
  const sockets = new Set<WebSocket>();
  const wss = new WebSocketServer({ noServer: true });
  const sendAll = (message: object) => { for (const socket of sockets) socket.send(JSON.stringify(message)); };
  const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
  const page = () => [
    '<!doctype html>', '<code>', 'HW: ' + hardware + '</br>', 'Rootfs : ' + (installed ? 'rootfs1' : 'rootfs2') + '</br>',
    'Boot ID: ' + (installed ? 'd3d7ca39' : 'b38ca59f') + '</br>',
    'Operating System: CyanOS ' + (installed ? after : before) + ' (CyanOS)</br>', '</code>',
  ].join('\n');
  const install = async () => {
    // Install steps as the device reports them, then a restart onto the other slot.
    await wait(20);
    sendAll({ type: 'message', level: '6', text: 'Software Update started !' });
    for (const percent of ['10', '50', '100']) {
      sendAll({ type: 'step', number: '5', step: '1', name: 'cyanos-' + hardware + '.rootfs.ext4.gz', percent });
      await wait(stepMs);
    }
    sendAll({ type: 'message', level: '6', text: 'SWUPDATE successful !' });
    installed = true;
  };
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    requests += 1;
    if (request.method === 'GET' && request.url === '/version.html') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(page());
      return;
    }
    if (request.method === 'POST' && request.url === '/upload') {
      const boundary = /boundary=(.+)$/.exec(String(request.headers['content-type']))?.[1] ?? '';
      const tail = Buffer.from('\r\n--' + boundary + '--\r\n');
      const hash = createHash('sha256');
      let head: Buffer | null = Buffer.alloc(0), held = Buffer.alloc(0), bytes = 0, fileName = '';
      request.on('data', (chunk: Buffer) => {
        let rest = chunk;
        if (head) {
          head = Buffer.concat([head, chunk]);
          const end = head.indexOf('\r\n\r\n');
          if (end < 0) return;
          fileName = /filename="([^"]+)"/.exec(head.toString('latin1', 0, end))?.[1] ?? '';
          rest = head.subarray(end + 4);
          head = null;
        }
        // The closing boundary is held back until the end, so only the file's own bytes are counted.
        const joined = Buffer.concat([held, rest]);
        const take = Math.max(0, joined.length - tail.length);
        hash.update(joined.subarray(0, take));
        bytes += take;
        held = Buffer.from(joined.subarray(take));
      });
      request.on('end', () => {
        uploads.push({ bytes, sha256: hash.digest('hex'), contentLength: Number(request.headers['content-length']), fileName });
        if (options.reject || !held.equals(tail)) { response.writeHead(500, { 'Content-Type': 'text/plain' }); response.end('Upload failed'); return; }
        response.writeHead(200, { 'Content-Type': 'text/plain' });
        response.end('Ok, ' + fileName + ' - ' + bytes + ' bytes.\r\n');
        void install();
      });
      return;
    }
    response.writeHead(404);
    response.end();
  });
  server.on('upgrade', (request, socket, head) => {
    if (request.url !== '/ws') { socket.destroy(); return; }
    wss.handleUpgrade(request, socket, head, client => {
      sockets.add(client);
      client.on('close', () => sockets.delete(client));
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    address: '127.0.0.1', port, uploads,
    get requests() { return requests; },
    get installed() { return installed; },
    async close() {
      for (const socket of sockets) socket.terminate();
      wss.close();
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    },
  };
}

/**
 * The firmware service's ways out, sent to the stand-in for each address instead: the real page reader, multipart upload
 * and progress socket run, over loopback. An address with no stand-in has no update page, and nothing leaves this Mac.
 */
export function redirectUpdatePages(pageFor: (address: string) => FakeUpdatePage | undefined): FirmwareReach {
  return {
    readPage: async (address, _port, signal) => { const page = pageFor(address); return page ? defaultReadPage(page.address, page.port, signal) : null; },
    upload: async (address, _port, file, name, size, signal) => {
      const page = pageFor(address);
      if (!page) throw new Error('No update page at ' + address);
      return defaultUpload(page.address, page.port, file, name, size, signal);
    },
    watch: (address, _port, onMessage) => { const page = pageFor(address); return page ? defaultWatch(page.address, page.port, onMessage) : () => undefined; },
  };
}
