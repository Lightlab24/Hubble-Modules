// Talks to one unit's support capture: one short WebSocket conversation per command, and the
// package's download over HTTP, saved on the Mac Hubble runs on. The page can't download (its
// frame is sandboxed), so the worker fetches the file and the page offers Show in Finder.
import WebSocket from 'ws';
import { mkdir, open as openFile, rename, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { SocketFactory } from '../transport.js';
import { captureFileName, dispositionName, parseReply, startCommand, type CaptureReply, type CaptureStatus, type StartOptions, type UsbDrive } from './protocol.js';

export interface CaptureServiceOptions {
  socket?: SocketFactory;
  fetch?: typeof fetch;
  /** Where saved captures go. Downloads › Cyanview captures in the home folder unless a test says. */
  folder?: () => string;
  timeoutMs?: number;
  now?: () => Date;
  /** Waited for before each command: a simulated unit that is still starting. */
  ready?: Promise<void>;
}
export interface SavedCapture { path: string; name: string; size: number; savedAt: string }

/** The unit has no support capture: its firmware is older than 26.11.1rc4, or the address isn't a Cyanview unit. */
export class CaptureUnavailable extends Error {}

const HOST = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

export class CaptureService {
  constructor(private readonly options: CaptureServiceOptions = {}) {}

  /** Sends one command and returns the unit's first answer. */
  async command(address: string, command: Record<string, unknown>, signal?: AbortSignal): Promise<CaptureReply> {
    if (!HOST.test(address)) throw new Error('Not an IPv4 address');
    await this.options.ready;
    const timeout = this.options.timeoutMs ?? 5000;
    return new Promise((resolve, reject) => {
      const socket = (this.options.socket ?? ((url, options) => new WebSocket(url, options)))(`ws://${address}/ws/capture`, { origin: `http://${address}`, handshakeTimeout: timeout, maxPayload: 4 * 1024 * 1024 });
      let settled = false;
      const done = (error: Error | null, reply?: CaptureReply) => {
        if (settled) return;
        settled = true; clearTimeout(timer); signal?.removeEventListener('abort', aborted);
        try { socket.close(); } catch { /* already closed */ }
        if (error) reject(error); else resolve(reply!);
      };
      const aborted = () => done(new Error('Cancelled'));
      const timer = setTimeout(() => done(new Error('The unit did not answer')), timeout);
      signal?.addEventListener('abort', aborted, { once: true });
      socket.once('unexpected-response', (_request, response) => done(new CaptureUnavailable(response.statusCode === 404 ? 'This unit has no support capture' : 'The unit refused the capture connection')));
      socket.once('error', error => done(error instanceof CaptureUnavailable ? error : new Error('Could not reach the unit')));
      socket.once('close', () => done(new Error('The unit closed the connection')));
      socket.once('open', () => socket.send(JSON.stringify(command)));
      socket.on('message', raw => {
        const reply = parseReply(raw.toString());
        // Answers to other pages' commands carry a type; ours is the one for this command or a plain status.
        if (reply && (!reply.type || reply.type === command.action || !reply.ok)) done(null, reply);
      });
    });
  }

  async status(address: string, signal?: AbortSignal): Promise<{ status: CaptureStatus | null; usb: UsbDrive[] | null }> {
    const reply = await this.command(address, { action: 'status' }, signal);
    if (!reply.ok) throw new Error(reply.error);
    return { status: reply.status, usb: reply.usb };
  }

  async start(address: string, options: StartOptions, signal?: AbortSignal): Promise<CaptureStatus | null> {
    const built = startCommand(options);
    if ('error' in built) throw new Error(built.error);
    const reply = await this.command(address, built.command, signal);
    if (!reply.ok) throw new Error(reply.error);
    return reply.status;
  }

  async stop(address: string, signal?: AbortSignal) { return this.simple(address, { action: 'stop' }, signal); }
  /** Deletes the unit's package (in memory), or one on its USB drive by id. */
  async discard(address: string, id?: string, signal?: AbortSignal) { return this.simple(address, id ? { action: 'capture_delete', id } : { action: 'discard' }, signal); }
  async usbList(address: string, signal?: AbortSignal): Promise<UsbDrive[]> {
    const reply = await this.command(address, { action: 'usb_list' }, signal);
    if (!reply.ok) throw new Error(reply.error);
    return reply.usb ?? [];
  }
  private async simple(address: string, command: Record<string, unknown>, signal?: AbortSignal) {
    const reply = await this.command(address, command, signal);
    if (!reply.ok) throw new Error(reply.error);
    return reply.status;
  }

  folder() { return this.options.folder?.() ?? path.join(os.homedir(), 'Downloads', 'Cyanview captures'); }

  /** Downloads the package and saves it under a name no other file has. Written to a part file first, so a broken download leaves nothing that looks finished. */
  async download(address: string, deviceName: string, id: string | undefined, signal?: AbortSignal): Promise<SavedCapture> {
    if (!HOST.test(address)) throw new Error('Not an IPv4 address');
    await this.options.ready;
    const url = `http://${address}/capture/download` + (id ? '?id=' + encodeURIComponent(id) : '');
    const response = await (this.options.fetch ?? fetch)(url, { signal });
    if (!response.ok || !response.body) throw new Error(response.status === 404 ? 'The unit has no capture to download' : 'The download failed (' + response.status + ')');
    const type = response.headers.get('content-type') ?? '';
    if (type.startsWith('text/')) throw new Error((await response.text()).trim() || 'The unit has no capture to download');
    const folder = this.folder();
    await mkdir(folder, { recursive: true });
    const wanted = captureFileName(deviceName, dispositionName(response.headers.get('content-disposition')), (this.options.now ?? (() => new Date()))());
    const target = await freeName(folder, wanted);
    const part = target + '.part';
    const file = await openFile(part, 'w');
    let size = 0;
    try {
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        await file.write(value);
      }
    } finally { await file.close(); }
    await rename(part, target);
    return { path: target, name: path.basename(target), size, savedAt: (this.options.now ?? (() => new Date()))().toISOString() };
  }
}

async function freeName(folder: string, name: string): Promise<string> {
  const dot = name.search(/\.(tar\.gz|tgz|tar|gz|zip)$/i), stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
  for (let n = 1; n < 1000; n++) {
    const candidate = path.join(folder, n === 1 ? name : stem + ' ' + n + ext);
    try { await stat(candidate); } catch { return candidate; }
  }
  throw new Error('Too many captures with this name');
}
