// A stand-in for a unit's support capture (`/ws/capture` and `/capture/download`), for tests,
// the preview and Simulated. It records nothing and never leaves the worker: the socket is an
// in-memory pair and the download a Response made in memory. A capture grows at a fixed rate
// until its limit or Stop, then offers a small file that says what it is. Units that "run"
// older firmware answer the capture socket with 404, as a real 26.10 or 26.11.1rc1 unit does.
import type { SocketFactory } from '../transport.js';
import { MemoryWebSocket, memoryWebSocketPair } from './sockets.js';

interface UnitState { phase: 'idle' | 'running' | 'stopping' | 'ready' | 'error'; bytes: number; maxBytes: number; startedAt: number; elapsedMs: number; stopReason: string | null; maxMs: number | null; archive: { name: string; size: number } | null }

export class SimulatedCaptureUnits {
  private readonly units = new Map<string, UnitState>();
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Bytes a running capture adds per second. */
  bytesPerSecond = 120_000;

  /** `capable` lists the addresses whose firmware has the capture; any other address answers 404. */
  constructor(private readonly capable: (address: string) => boolean) {}

  async start() {
    this.timer = setInterval(() => this.tick(), 250);
    this.timer.unref?.();
  }

  async close() { if (this.timer) clearInterval(this.timer); this.timer = null; }

  /** A socket factory for `ws://<unit>/ws/capture` that stays in memory. */
  socket(): SocketFactory {
    return url => {
      const target = new URL(url), address = target.hostname;
      const [client, server] = memoryWebSocketPair();
      if (!this.capable(address) || target.pathname !== '/ws/capture') {
        setImmediate(() => { client.emit('unexpected-response', {}, { statusCode: 404 }); client.terminate(); });
        return client as never;
      }
      client.readyState = server.readyState = MemoryWebSocket.OPEN;
      server.on('message', raw => this.command(address, server, String(raw)));
      setImmediate(() => client.emit('open'));
      return client as never;
    };
  }

  /** A fetch for `http://<unit>/capture/download` that answers from memory. */
  fetch(): typeof fetch {
    return (async (input: string | URL | Request) => {
      const target = new URL(typeof input === 'string' || input instanceof URL ? input : input.url), address = target.hostname;
      const unit = this.units.get(address);
      if (target.pathname !== '/capture/download' || !unit?.archive || unit.phase !== 'ready') return new Response('no capture package available', { status: 404, headers: { 'content-type': 'text/plain' } });
      const body = 'Simulated Cyanview support capture from ' + address + '. A real one is encrypted for Cyanview support.\n';
      return new Response(body, { status: 200, headers: { 'content-type': 'application/gzip', 'content-disposition': `attachment; filename="${unit.archive.name}"` } });
    }) as typeof fetch;
  }

  private unit(address: string): UnitState {
    let unit = this.units.get(address);
    if (!unit) { unit = { phase: 'idle', bytes: 0, maxBytes: 0, startedAt: 0, elapsedMs: 0, stopReason: null, maxMs: null, archive: null }; this.units.set(address, unit); }
    return unit;
  }

  private status(address: string) {
    const unit = this.unit(address);
    return { phase: unit.phase, bytes: unit.bytes, max_bytes: unit.maxBytes, elapsed_ms: unit.elapsedMs, stop_reason: unit.stopReason, error: null, failures: [], warnings: [], archive: unit.archive, captures: [] };
  }

  private command(address: string, ws: MemoryWebSocket, raw: string) {
    let command: Record<string, unknown>;
    try { command = JSON.parse(raw); } catch { return; }
    const unit = this.unit(address), action = String(command.action ?? '');
    const reply = (extra: Record<string, unknown> = {}) => ws.send(JSON.stringify({ ok: true, type: action, status: this.status(address), usb: [], ...extra }));
    const refuse = (error: string) => ws.send(JSON.stringify({ ok: false, type: action, error }));
    switch (action) {
      case 'status': return reply();
      case 'usb_list': return ws.send(JSON.stringify({ ok: true, type: 'usb_list', devices: [] }));
      case 'start': {
        if (unit.phase === 'running' || unit.phase === 'stopping') return refuse('A capture is already running');
        if (unit.phase === 'ready') return refuse('Download or delete the previous capture first');
        const maxMb = Number(command.max_mb ?? 50), maxMinutes = command.max_minutes === undefined ? null : Number(command.max_minutes);
        Object.assign(unit, { phase: 'running', bytes: 0, maxBytes: maxMb * 1_000_000, startedAt: Date.now(), elapsedMs: 0, stopReason: null, maxMs: maxMinutes === null ? null : maxMinutes * 60_000, archive: null });
        return reply();
      }
      case 'stop':
        if (unit.phase !== 'running') return refuse('No capture is running');
        this.finish(address, 'user');
        return reply();
      case 'discard': case 'capture_delete':
        Object.assign(unit, { phase: 'idle', bytes: 0, maxBytes: 0, elapsedMs: 0, stopReason: null, archive: null });
        return reply();
      default: return refuse('Unknown action');
    }
  }

  private finish(address: string, reason: string) {
    const unit = this.unit(address);
    unit.phase = 'ready'; unit.stopReason = reason;
    unit.archive = { name: 'capture-' + address.replace(/\./g, '-') + '.tar.gz', size: unit.bytes };
  }

  private tick() {
    const now = Date.now();
    for (const [address, unit] of this.units) {
      if (unit.phase !== 'running') continue;
      unit.elapsedMs = now - unit.startedAt;
      unit.bytes = Math.min(unit.maxBytes, Math.round(unit.elapsedMs / 1000 * this.bytesPerSecond));
      if (unit.bytes >= unit.maxBytes) this.finish(address, 'size_limit');
      else if (unit.maxMs !== null && unit.elapsedMs >= unit.maxMs) this.finish(address, 'time_limit');
    }
  }
}
