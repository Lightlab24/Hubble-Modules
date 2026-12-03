// Cyanview's support capture, as its own config page drives it (firmware 26.11.1rc4 and later,
// Diagnostics > Start capture), decoded from that page's code on Dec 3 2026. Unofficial.
//
// The unit takes JSON commands on `ws://<unit>/ws/capture` and answers with
// `{ ok: true, type?, status?, usb? }` or `{ ok: false, type?, error }`. A capture runs tcpdump
// (plus logs and MQTT) on the unit until a size or time limit or Stop, then builds a package the
// unit keeps until it is downloaded from `http://<unit>/capture/download` or deleted. Every file
// in it is encrypted for Cyanview support, so Hubble can save it but not read it.

export type CapturePhase = 'idle' | 'running' | 'stopping' | 'ready' | 'error';
export interface CaptureFile { id: string; name: string; size: number; usb: boolean; stopReason: string | null }
export interface CaptureStatus {
  phase: CapturePhase;
  bytes: number;
  maxBytes: number;
  elapsedMs: number;
  stopReason: string | null;
  error: string | null;
  failures: string[];
  warnings: string[];
  /** The package kept in the unit's memory, downloaded from `/capture/download`. */
  archive: { name: string; size: number } | null;
  /** Packages kept on a USB drive, each downloaded with `?id=`. */
  captures: CaptureFile[];
}
export interface UsbDrive { device: string; label: string | null; mountpoint: string | null; size: number }
export type CaptureReply = { ok: true; type: string | null; status: CaptureStatus | null; usb: UsbDrive[] | null } | { ok: false; type: string | null; error: string };

const num = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : 0;
const text = (value: unknown) => typeof value === 'string' && value ? value : null;
const texts = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
const PHASES: readonly CapturePhase[] = ['idle', 'running', 'stopping', 'ready', 'error'];

export function parseStatus(value: unknown): CaptureStatus | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const phase = PHASES.includes(raw.phase as CapturePhase) ? raw.phase as CapturePhase : 'idle';
  const archive = raw.archive && typeof raw.archive === 'object' ? raw.archive as Record<string, unknown> : null;
  return {
    phase, bytes: num(raw.bytes), maxBytes: num(raw.max_bytes), elapsedMs: num(raw.elapsed_ms),
    stopReason: text(raw.stop_reason), error: text(raw.error), failures: texts(raw.failures), warnings: texts(raw.warnings),
    archive: archive && typeof archive.name === 'string' ? { name: archive.name, size: num(archive.size) } : null,
    captures: (Array.isArray(raw.captures) ? raw.captures : []).flatMap(item => {
      if (!item || typeof item !== 'object') return [];
      const file = item as Record<string, unknown>;
      return typeof file.id === 'string' && typeof file.name === 'string' ? [{ id: file.id, name: file.name, size: num(file.size), usb: file.storage === 'usb', stopReason: text(file.stop_reason) }] : [];
    }),
  };
}

export function parseReply(message: string): CaptureReply | null {
  let value: unknown;
  try { value = JSON.parse(message); } catch { return null; }
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const type = text(raw.type);
  if (raw.ok === false) return { ok: false, type, error: text(raw.error) ?? 'The unit refused it' };
  const usbList = type === 'usb_list' ? raw.devices : raw.usb;
  const usb = Array.isArray(usbList) ? usbList.flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const drive = item as Record<string, unknown>;
    return typeof drive.device === 'string' ? [{ device: drive.device, label: text(drive.label), mountpoint: text(drive.mountpoint), size: num(drive.size) }] : [];
  }) : null;
  return { ok: true, type, status: parseStatus(raw.status), usb };
}

export type CaptureFilter = { mode: 'all' } | { mode: 'easy'; targets: { ip: string; port?: number }[] } | { mode: 'advanced'; expr: string };
export interface StartOptions { filter: CaptureFilter; maxMb?: number; maxMinutes?: number; storage?: string }

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
/** The start command, checked as Cyanview's page checks it. */
export function startCommand(options: StartOptions): { command: Record<string, unknown> } | { error: string } {
  const filter = options.filter;
  if (filter.mode === 'easy') {
    const target = filter.targets[0];
    if (!target || !IPV4.test(target.ip)) return { error: 'Enter the IP address of the device' };
    if (target.port !== undefined && (!Number.isInteger(target.port) || target.port < 1 || target.port > 65535)) return { error: 'Port must be between 1 and 65535' };
  }
  if (filter.mode === 'advanced' && !filter.expr.trim()) return { error: 'Enter a tcpdump filter expression' };
  const command: Record<string, unknown> = { action: 'start', filter: filter.mode === 'advanced' ? { mode: 'advanced', expr: filter.expr.trim() } : filter };
  if (options.maxMb !== undefined) {
    if (!Number.isInteger(options.maxMb) || options.maxMb < 5 || options.maxMb > 3500) return { error: 'Size limit is 5 to 3,500 MB' };
    command.max_mb = options.maxMb;
  }
  if (options.maxMinutes !== undefined) {
    if (!Number.isInteger(options.maxMinutes) || options.maxMinutes < 1 || options.maxMinutes > 1440) return { error: 'Time limit is 1 to 1,440 minutes' };
    command.max_minutes = options.maxMinutes;
  }
  if (options.storage) command.storage = options.storage;
  return { command };
}

/** Why a capture stopped, in the operator's words (Cyanview's own reasons). */
export function stopReasonText(reason: string | null): string {
  switch (reason) {
    case 'user': return 'Stopped by you';
    case 'size_limit': return 'Stopped at the size limit';
    case 'time_limit': return 'Stopped at the time limit';
    case 'disk_nearly_full': return 'Stopped: the storage is nearly full';
    case 'storage_lost': return 'Stopped: the storage disappeared';
    case 'interrupted': return 'Interrupted (crash or power loss), recovered';
    case 'found': return 'Found on the drive';
    default: return 'Ready';
  }
}

/** A file name the Mac can hold, from the unit's own name for the package and the device's name. */
export function captureFileName(deviceName: string, served: string | null, now: Date): string {
  const safe = (value: string) => value.replace(/[/\\:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim();
  const stamp = now.toISOString().slice(0, 16).replace('T', ' ').replace(':', '-');
  const base = served ? safe(served) : 'capture ' + stamp + '.tar.gz';
  return safe(deviceName || 'Cyanview') + ' ' + base;
}

/** The file name a download carries in Content-Disposition, if any. */
export function dispositionName(header: string | null): string | null {
  if (!header) return null;
  const star = /filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i.exec(header);
  if (star) { try { return decodeURIComponent(star[1]!.trim().replace(/^"|"$/g, '')); } catch { /* fall through */ } }
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(header);
  return plain ? plain[1]!.trim() : null;
}
