import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, rm, stat, type FileHandle } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Firmware for RIOs, RCPs and Gateways goes through each device's own System Update page, which takes one SWU file per
// upload. Every target is checked against the package it is given before any byte is sent to it.

export const FIRMWARE_PORT = 8080;
export const FIRMWARE_MAX_BYTES = 300 * 1024 * 1024;
/** Bytes in each part the page sends: 240,000 characters of base64, inside the 262,144 characters Hubble lets a page value hold. */
export const FIRMWARE_PART_BYTES = 180_000;
const PART_CHARS = 240_000;
const HEADER_BYTES = 110;
const REBOOT_TIMEOUT_MS = 8 * 60 * 1000;
/** A transfer no part has reached for this long was left behind, by a reload or a part that failed, so a new file may take its place. */
const TRANSFER_IDLE_MS = 5000;
export type FirmwareKind = 'RIO' | 'RCP' | 'Gateway';

/**
 * The family key a package is built for, as written in its sw-description: cy-rio-rev2 for a RIO, plain cy-rcp for an
 * RCP, and cy-gateway-pc-x86-64 for a Gateway (26.11.1rc4). A key is the kind's name alone or followed by a dash, so cy-rcpx
 * is no RCP. A device's own page names the same key on its HW line, and a file goes only to a device whose key is its own.
 */
export const familyKind = (family: string | null): FirmwareKind | null =>
  !family ? null : /^cy-rio(-|$)/i.test(family) ? 'RIO' : /^cy-rcp(-|$)/i.test(family) ? 'RCP' : /^cy-(gateway|gwy)(-|$)/i.test(family) ? 'Gateway' : null;

/** A kind with its article, as a sentence names it: a RIO, an RCP, a Gateway. */
const aKind = (kind: string | null, unknown = 'this kind of') => kind === 'RCP' ? 'an RCP' : kind === 'RIO' ? 'a RIO' : kind ? 'a ' + kind : unknown;

/** The kind a file name claims. Only the start of the name is read, so a renamed file can't pass as another kind. */
export const fileNameKind = (fileName: string): FirmwareKind | null =>
  /^cy-rio-/i.test(fileName) ? 'RIO' : /^cy-rcp-/i.test(fileName) ? 'RCP' : /^cy-(gateway|gwy|gw)-/i.test(fileName) ? 'Gateway' : null;

/** The first cpio entry of an SWU archive, which is always sw-description. */
export function firstCpioEntry(buffer: Buffer): { name: string; body: Buffer } | null {
  if (buffer.length < HEADER_BYTES) return null;
  const magic = buffer.toString('latin1', 0, 6);
  if (magic !== '070701' && magic !== '070702') return null;
  const fileSize = Number.parseInt(buffer.toString('latin1', 54, 62), 16);
  const nameSize = Number.parseInt(buffer.toString('latin1', 94, 102), 16);
  if (!Number.isFinite(fileSize) || !Number.isFinite(nameSize) || nameSize < 2 || buffer.length < HEADER_BYTES + nameSize) return null;
  const name = buffer.toString('utf8', HEADER_BYTES, HEADER_BYTES + nameSize - 1);
  let start = HEADER_BYTES + nameSize;
  start += (4 - (start % 4)) % 4;
  if (fileSize > 1024 * 1024 || buffer.length < start + fileSize) return null;
  return { name, body: buffer.subarray(start, start + fileSize) };
}

export function parseSoftwareDescription(text: string) {
  const families = [...new Set([...text.matchAll(/^\s*(cy-[a-z0-9-]+)\s*=\s*\{/gm)].map(match => match[1]!))];
  const version = /\bversion\s*=\s*"([^"]+)"/.exec(text)?.[1] ?? null;
  const list = /hardware-compatibility\s*:\s*\[([^\]]*)\]/.exec(text)?.[1] ?? '';
  const revisions = [...list.matchAll(/"([^"]+)"/g)].map(match => match[1]!);
  /** The software a package with no hardware of its own updates, from "Update for cy-gateway-all". */
  const software = /\bdescription\s*=\s*"Update for (cy-[a-z0-9-]+)"/.exec(text)?.[1] ?? null;
  return { families, version, revisions, software };
}

export type FirmwarePackage = {
  id: string;
  fileName: string;
  size: number;
  sha256: string;
  family: string | null;
  kind: FirmwareKind | null;
  version: string | null;
  revisions: string[];
  /** Anything that stops this file from being sent to any device. */
  problems: string[];
  /** Things the operator should see, which don't stop the update. */
  warnings: string[];
};

export function describePackage(fileName: string, size: number, sha256: string, head: Buffer): FirmwarePackage {
  const problems: string[] = [], warnings: string[] = [];
  const entry = firstCpioEntry(head);
  let family: string | null = null, version: string | null = null, revisions: string[] = [];
  if (!entry || entry.name !== 'sw-description') {
    problems.push('Not a Cyanview update file (SWU). Choose the file that came from Cyanview.');
  } else {
    const parsed = parseSoftwareDescription(entry.body.toString('utf8'));
    version = parsed.version;
    revisions = parsed.revisions;
    if (parsed.families.length === 1) family = parsed.families[0]!;
    // cy-gateway-all_…_armhf.swu is such a file: it installs the cy-gateway-all software with dpkg, and only its own script
    // knows which devices it is for (RCPs and RIOs, not a Gateway). Nothing on a device's page can be checked against it.
    else if (!parsed.families.length && parsed.software) problems.push('This file updates the ' + parsed.software + ' software, not CyanOS, and names no hardware a device can be checked against, so it isn’t sent. Choose the device’s CyanOS file (cy-…-cyanos-….swu).');
    else problems.push('The file names no single hardware family, so its target is unclear.');
  }
  const kind = familyKind(family);
  const nameKind = fileNameKind(fileName);
  if (family && !kind) problems.push('This file is for hardware (' + family + ') that Hubble doesn’t update yet.');
  if (nameKind && kind && nameKind !== kind) problems.push('The file name says ' + nameKind + ' but the package is for ' + aKind(kind) + '. It is not sent to any device.');
  if (!nameKind) problems.push('The file name must start with the device it is for, such as cy-rio-, cy-rcp- or cy-gateway-. Use the file Cyanview published.');
  const nameVersion = /(\d+\.\d+\.\d+(?:rc\d+)?)/.exec(fileName)?.[1] ?? null;
  // What a device will report only matters for a file that can be sent.
  if (!problems.length && version && nameVersion && version !== nameVersion) warnings.push('The package says version ' + version + ' inside, but the file name says ' + nameVersion + '. The device will report ' + nameVersion + '.');
  // The version inside lags behind (26.10.1 in the 26.11.1rc4 files). A device reports its new system's own version, the
  // one in the file name: the Gateway's 26.11.1rc4 image says VERSION_ID=26.11.1rc4, and RCP 1 reported 26.11.1rc4 after.
  return { id: '', fileName, size, sha256, family, kind, version: nameVersion ?? version, revisions, problems, warnings };
}

/** What a device's own System Update page reports about it. */
export type DeviceUpdateInfo = {
  hardware: string | null;
  osVersion: string | null;
  rootfs: string | null;
  bootId: string | null;
};

export function parseVersionPage(html: string): DeviceUpdateInfo {
  const line = (label: string) => new RegExp(label + '\\s*:\\s*([^<\\n]+)').exec(html)?.[1]?.trim() ?? null;
  const os = line('Operating System');
  return {
    hardware: line('HW'),
    osVersion: os ? os.replace(/\s*\(CyanOS\)\s*$/, '').replace(/^CyanOS\s*/, '') : null,
    rootfs: line('Rootfs'),
    bootId: line('Boot ID'),
  };
}

export type FirmwareDevice = {
  id: string;
  name: string;
  kind: string;
  address: string;
  online: boolean;
};

export type FirmwareTarget = {
  deviceId: string;
  name: string;
  kind: string;
  address: string;
  selectable: boolean;
  checked: boolean;
  reason: string | null;
  current: DeviceUpdateInfo | null;
  /** Its own update page is still being read. Only the first list, given as the file starts, has these. */
  checking?: boolean;
  /** What happens to an RCP's panel settings: how many are kept across the install, or why none can be. */
  panel?: string | null;
};

export type FirmwareProgress = {
  deviceId: string;
  name: string;
  phase: 'checking' | 'uploading' | 'installing' | 'rebooting' | 'restoring' | 'done' | 'failed';
  percent: number | null;
  step: string;
  result: string | null;
  error: string | null;
  messages: string[];
  /** What its own page says once it is back: the version and rootfs it now runs, which its row shows. */
  current?: DeviceUpdateInfo | null;
  /** An RCP's panel settings: saved before the file went, then how many were put back once it was up again. */
  panel?: string | null;
};

export type FirmwareJob = {
  id: string;
  packageId: string;
  fileName: string;
  version: string | null;
  state: 'running' | 'done';
  startedAt: string;
  targets: FirmwareProgress[];
};

export type FirmwareLog = (entry: { level: 'info' | 'error'; message: string }) => void;

export interface FirmwareServiceOptions {
  devices: () => Promise<FirmwareDevice[]>;
  log: FirmwareLog;
  port?: number;
  tempDir?: string;
  /** Reads a device's update page. Tests replace it. */
  readPage?: (address: string, port: number, signal: AbortSignal) => Promise<DeviceUpdateInfo | null>;
  /** Sends one file to a device's update page and resolves with its reply. */
  upload?: (address: string, port: number, filePath: string, fileName: string, size: number, signal: AbortSignal) => Promise<{ status: number; body: string }>;
  watch?: (address: string, port: number, onMessage: (message: Record<string, unknown>) => void) => () => void;
  pollMs?: number;
  /** How long a transfer may go without a part before a new file may take its place. */
  transferIdleMs?: number;
  /** Keeps an RCP's panel settings across its install. Without it, an install leaves them to the device. */
  panel?: PanelKeeper;
}

/**
 * An RCP's panel settings, kept across a firmware install: an install can start them afresh (RCP 1, Dec 4, 2026), so
 * they are saved just before the file is sent and put back once the device is up on its new firmware.
 */
export interface PanelKeeper {
  /** How many settings would be kept, or null when the device has no panel settings to keep or hasn't reported them. */
  count(device: FirmwareDevice): number | null;
  /** Saves them, or null when there is nothing to save. */
  save(device: FirmwareDevice): Promise<unknown | null>;
  /** Puts them back once the device is up again. The install stands whatever this says. */
  restore(device: FirmwareDevice, saved: unknown, signal: AbortSignal): Promise<{ summary: string; complete: boolean }>;
}

/** The ways out to a device's update page, which tests and the preview replace. */
export type FirmwareReach = Partial<Pick<FirmwareServiceOptions, 'port' | 'readPage' | 'upload' | 'watch' | 'pollMs' | 'tempDir'>>;

/** No update page anywhere: for Simulated, whose controllers have none, and for tests that don't ask for one. */
export const noUpdatePages: FirmwareReach = {
  readPage: async () => null,
  upload: async () => { throw new Error('No update page here'); },
  watch: () => () => undefined,
};

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('Cancelled')); }, { once: true });
});

export async function defaultReadPage(address: string, port: number, signal: AbortSignal): Promise<DeviceUpdateInfo | null> {
  try {
    const response = await fetch('http://' + address + ':' + port + '/version.html', { signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]) });
    if (!response.ok) return null;
    return parseVersionPage(await response.text());
  } catch {
    return null;
  }
}

export function defaultUpload(address: string, port: number, filePath: string, fileName: string, size: number, signal: AbortSignal): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const boundary = '----HubbleFirmware' + randomUUID().replace(/-/g, '');
    const safeName = fileName.replace(/["\r\n]/g, '_');
    const head = Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="' + safeName + '"\r\nContent-Type: application/octet-stream\r\n\r\n');
    const tail = Buffer.from('\r\n--' + boundary + '--\r\n');
    const request = httpRequest({
      host: address, port, path: '/upload', method: 'POST',
      headers: {
        'Content-Type': 'multipart/form-data; boundary=' + boundary,
        'Content-Length': String(head.length + size + tail.length),
        Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest',
      },
    }, response => {
      const chunks: Buffer[] = [];
      response.on('data', chunk => chunks.push(chunk as Buffer));
      response.on('end', () => resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
      response.on('error', reject);
    });
    request.on('error', reject);
    const onAbort = () => request.destroy(new Error('Cancelled'));
    signal.addEventListener('abort', onAbort, { once: true });
    request.on('close', () => signal.removeEventListener('abort', onAbort));
    request.write(head);
    const file = createReadStream(filePath);
    file.on('error', error => request.destroy(error));
    file.on('end', () => request.end(tail));
    file.pipe(request, { end: false });
  });
}

export function defaultWatch(address: string, port: number, onMessage: (message: Record<string, unknown>) => void): () => void {
  const socket = new WebSocket('ws://' + address + ':' + port + '/ws');
  socket.onmessage = event => {
    try {
      const message = JSON.parse(String(event.data)) as unknown;
      if (message && typeof message === 'object') onMessage(message as Record<string, unknown>);
    } catch { /* not JSON, so not a progress message */ }
  };
  socket.onerror = () => undefined;
  return () => socket.close();
}

/** A file name without any folder. */
const baseName = (fileName: unknown) => String(fileName ?? '').split(/[\\/]/).pop() ?? '';

function decodePart(text: unknown): Buffer {
  if (typeof text !== 'string' || text.length === 0 || text.length > PART_CHARS || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) throw new Error('Invalid file part');
  return Buffer.from(text, 'base64');
}

export type PublicPackage = FirmwarePackage & { ready: boolean };

type Transfer = {
  id: string;
  path: string;
  handle: FileHandle;
  /** The whole file's size when the page gave it at the start: parts then go to their own place, in any order. */
  size: number | null;
  partBytes: number;
  /** Which parts have arrived, when the size is known. */
  received: Uint8Array;
  /** Bytes written so far, and the part due next when parts come in order. */
  written: number;
  next: number;
  /** The package already described from the file's first part, for a transfer that began with it. */
  packageId: string | null;
  begunAt: number;
  /** When a part last arrived. */
  touched: number;
};

type StoredPackage = FirmwarePackage & { path: string; ready: boolean };

/** A transfer begun. With problems found in the first part, nothing is to be sent and there is no id. */
export type FirmwareBegun = { id: string | null; partBytes: number; package: PublicPackage | null; targets: FirmwareTarget[] };

export type FirmwareBeginInput = {
  fileName?: string;
  /** The whole file's size. Without it, parts must come in order. */
  size?: number;
  partBytes?: number;
  /** The file's first part, base64. With it the package is described, and its devices listed, before the rest is sent. */
  text?: string;
};

export function createFirmwareService(options: FirmwareServiceOptions) {
  const port = options.port ?? FIRMWARE_PORT;
  const readPage = options.readPage ?? defaultReadPage;
  const upload = options.upload ?? defaultUpload;
  const watch = options.watch ?? defaultWatch;
  const pollMs = options.pollMs ?? 3000;
  const idleMs = options.transferIdleMs ?? TRANSFER_IDLE_MS;
  const dir = options.tempDir ?? path.join(tmpdir(), 'cyanview-firmware');
  const transfers = new Map<string, Transfer>();
  const packages = new Map<string, StoredPackage>();
  /** The latest check of every device against each package, so committing the file doesn't read every device again. */
  const checks = new Map<string, Promise<FirmwareTarget[]>>();
  let active: FirmwareJob | null = null;
  let latest: FirmwareJob | null = null;
  const controllers = new Map<string, AbortController>();

  const removeFile = (filePath: string) => rm(filePath, { force: true }).catch(() => undefined);
  const drop = (transfer: Transfer) => {
    transfers.delete(transfer.id);
    const removed = transfer.handle.close().catch(() => undefined).then(() => removeFile(transfer.path));
    return Promise.all([removed, transfer.packageId && !packages.get(transfer.packageId)?.ready ? forget(transfer.packageId) : undefined]);
  };
  const forget = async (packageId: string) => {
    const pkg = packages.get(packageId);
    packages.delete(packageId); checks.delete(packageId);
    if (pkg?.path) await removeFile(pkg.path);
  };
  const expire = () => {
    const now = Date.now();
    for (const transfer of [...transfers.values()]) if (now - transfer.touched > idleMs) void drop(transfer);
  };

  return {
    begin,

    async part(input: { id: string; index: number; text: string }): Promise<{ accepted: number }> {
      const transfer = transfers.get(input.id);
      if (!transfer) throw new Error('File transfer expired. Choose the file again.');
      await writePart(transfer, input.index, input.text);
      return { accepted: input.index };
    },

    async commit(input: { id: string; fileName: string }, signal: AbortSignal) {
      const transfer = transfers.get(input.id);
      if (!transfer) throw new Error('File transfer expired. Choose the file again.');
      transfers.delete(input.id);
      let pkg: StoredPackage;
      try {
        await transfer.handle.close();
        const fileName = baseName(input.fileName);
        if (!fileName.toLowerCase().endsWith('.swu')) throw new Error('Choose a .swu file');
        if (transfer.size !== null) {
          const missing = transfer.received.indexOf(0);
          if (missing >= 0) throw new Error('Part ' + (missing + 1) + ' of ' + transfer.received.length + ' of the file didn’t arrive. Choose the file again.');
        }
        const info = await stat(transfer.path);
        if (transfer.size !== null && info.size !== transfer.size) throw new Error('The file arrived incomplete. Choose the file again.');
        const hash = createHash('sha256');
        for await (const chunk of createReadStream(transfer.path, { signal })) hash.update(chunk as Buffer);
        const head = Buffer.alloc(Math.min(info.size, 256 * 1024));
        const handle = await open(transfer.path, 'r');
        try { await handle.read(head, 0, head.length, 0); } finally { await handle.close(); }
        const early = transfer.packageId ? packages.get(transfer.packageId) : undefined;
        pkg = { ...describePackage(fileName, info.size, hash.digest('hex'), head), id: early?.id ?? randomUUID(), path: transfer.path, ready: true };
        // The devices were checked against the first part. Read from the whole file, the package must still say the same.
        if (early && (pkg.kind !== early.kind || pkg.family !== early.family || pkg.version !== early.version || pkg.problems.length)) checks.delete(early.id);
        packages.set(pkg.id, pkg);
        const seconds = (Date.now() - transfer.begunAt) / 1000;
        options.log({ level: 'info', message: 'Firmware file ready: ' + fileName + ' (' + info.size + ' bytes, ' + (pkg.kind ?? 'unknown kind') + '), received in ' + seconds.toFixed(1) + ' s (' + (info.size / 1048576 / Math.max(seconds, 0.001)).toFixed(1) + ' MB/s)' });
      } catch (error) {
        await transfer.handle.close().catch(() => undefined);
        await removeFile(transfer.path);
        if (transfer.packageId) await forget(transfer.packageId);
        throw error;
      }
      const earlier = checks.get(pkg.id);
      const targets = (earlier ? await earlier.catch(() => null) : null) ?? await check(pkg.id, signal);
      return { package: publicPackage(pkg), targets };
    },

    async targets(packageId: string, signal: AbortSignal) {
      return check(packageId, signal);
    },

    async install(input: { packageId: string; deviceIds: string[] }) {
      const pkg = packages.get(input.packageId);
      if (!pkg) throw new Error('Choose the firmware file again');
      if (!pkg.ready) throw new Error('The file is still being sent. Install when it has arrived.');
      if (active) throw new Error('A firmware update is already running. Wait for it to finish.');
      const devices = await options.devices();
      const chosen = input.deviceIds.map(id => devices.find(device => device.id === id)).filter((device): device is FirmwareDevice => Boolean(device));
      if (chosen.length !== input.deviceIds.length) throw new Error('A selected device is no longer in this module. Refresh and choose again.');
      // Checked again here, before anything is sent: a file never goes to a device of another kind.
      if (pkg.problems.length) throw new Error('Nothing was sent. ' + pkg.problems[0]!);
      const refused = chosen.filter(device => !pkg.kind || device.kind !== pkg.kind || !device.address);
      if (refused.length) throw new Error('Nothing was sent. ' + refused.map(device => device.name).join(', ') + ' can’t take ' + aKind(pkg.kind) + ' file.');
      const job: FirmwareJob = {
        id: randomUUID(), packageId: pkg.id, fileName: pkg.fileName, version: pkg.version, state: 'running', startedAt: new Date().toISOString(),
        targets: chosen.map(device => ({ deviceId: device.id, name: device.name, phase: 'checking', percent: null, step: 'Checking', result: null, error: null, messages: [] })),
      };
      active = job; latest = job;
      options.log({ level: 'info', message: 'Firmware ' + pkg.version + ' sent to ' + chosen.length + (chosen.length === 1 ? ' device' : ' devices') + ' at the same time' });
      // Every device starts at once. Each one's failure stays with that device.
      void Promise.allSettled(chosen.map((device, index) => runOne(job, job.targets[index]!, device, pkg)))
        .then(() => { job.state = 'done'; active = null; return forget(pkg.id); });
      return { jobId: job.id, targets: job.targets.length };
    },

    status(jobId?: string | null) {
      const job = jobId ? [active, latest].find(item => item?.id === jobId) : latest;
      return job ? structuredClone(job) : null;
    },

    cancel() {
      for (const controller of controllers.values()) controller.abort();
    },

    /** Stops every install and removes every copy of a file, before the worker goes: a 200 MB copy is never left behind. */
    async dispose() {
      for (const controller of controllers.values()) controller.abort();
      await Promise.all([...[...transfers.values()].map(drop), ...[...packages.keys()].map(forget)]);
    },
  };

  /** Without the first part, the file's parts must come in order and nothing is described until the commit. */
  async function begin(): Promise<FirmwareBegun & { id: string }>;
  async function begin(input: FirmwareBeginInput): Promise<FirmwareBegun>;
  async function begin(input: FirmwareBeginInput = {}): Promise<FirmwareBegun> {
    expire();
    if (transfers.size >= 1) throw new Error('Finish the file that is already being sent first');
    // Only one file waits to be installed at a time: an earlier one that was never installed is removed.
    for (const id of [...packages.keys()]) if (id !== active?.packageId) void forget(id);
    const size = input.size === undefined ? null : input.size;
    if (size !== null && (!Number.isSafeInteger(size) || size <= 0)) throw new Error('Invalid file size');
    if (size !== null && size > FIRMWARE_MAX_BYTES) throw new Error('This file is too large for a Cyanview update');
    const partBytes = input.partBytes ?? FIRMWARE_PART_BYTES;
    if (!Number.isSafeInteger(partBytes) || partBytes < 1 || partBytes > (PART_CHARS / 4) * 3) throw new Error('Invalid part size');
    const id = randomUUID();
    const filePath = path.join(dir, id + '.swu');
    let described: StoredPackage | null = null;
    if (input.text !== undefined) {
      // The first part names the package, so its problems, and the devices it can go to, show before the rest is sent.
      if (size === null) throw new Error('Invalid file size');
      const fileName = baseName(input.fileName);
      if (!fileName.toLowerCase().endsWith('.swu')) throw new Error('Choose a .swu file');
      const head = decodePart(input.text);
      if (head.length !== Math.min(partBytes, size)) throw new Error('Invalid file part');
      described = { ...describePackage(fileName, size, '', head), id: randomUUID(), path: filePath, ready: false };
      packages.set(described.id, described);
      if (described.problems.length) {
        // A file that can't go anywhere isn't sent at all.
        described.path = '';
        return { id: null, partBytes, package: publicPackage(described), targets: await quickTargets(described) };
      }
    }
    await mkdir(dir, { recursive: true });
    const handle = await open(filePath, 'w');
    const now = Date.now();
    const transfer: Transfer = {
      id, path: filePath, handle, size, partBytes, received: new Uint8Array(size === null ? 0 : Math.ceil(size / partBytes)),
      written: 0, next: 0, packageId: described?.id ?? null, begunAt: now, touched: now,
    };
    transfers.set(id, transfer);
    if (input.text !== undefined) await writePart(transfer, 0, input.text);
    return { id, partBytes, package: described ? publicPackage(described) : null, targets: described ? await quickTargets(described) : [] };
  }

  async function writePart(transfer: Transfer, index: number, text: string) {
    const bytes = decodePart(text);
    let offset: number;
    if (transfer.size === null) {
      if (index !== transfer.next) throw new Error('File parts arrived out of order. Choose the file again.');
      if (transfer.written + bytes.length > FIRMWARE_MAX_BYTES) throw new Error('This file is too large for a Cyanview update');
      offset = transfer.written;
      transfer.next += 1;
    } else {
      // Several parts are in flight at once, so each is written at its own place, and the commit checks that all came.
      if (!Number.isSafeInteger(index) || index < 0 || index >= transfer.received.length) throw new Error('Invalid file part');
      offset = index * transfer.partBytes;
      if (bytes.length !== Math.min(transfer.partBytes, transfer.size - offset)) throw new Error('Invalid file part');
    }
    transfer.touched = Date.now();
    await transfer.handle.write(bytes, 0, bytes.length, offset);
    if (transfer.size === null) transfer.written += bytes.length;
    else transfer.received[index] = 1;
    transfer.touched = Date.now();
  }

  function publicPackage(pkg: StoredPackage) {
    const { id, fileName, size, sha256, family, kind, version, revisions, problems, warnings, ready } = pkg;
    return { id, fileName, size, sha256, family, kind, version, revisions, problems, warnings, ready };
  }

  function check(packageId: string, signal: AbortSignal) {
    const done = targetsFor(packageId, signal);
    checks.set(packageId, done);
    done.catch(() => { if (checks.get(packageId) === done) checks.delete(packageId); });
    return done;
  }

  /** Every device, with what can be told without reading its page; the ones whose page is still to read say Checking. */
  async function quickTargets(pkg: FirmwarePackage): Promise<FirmwareTarget[]> {
    const devices = await options.devices();
    return devices.map(device => {
      const base = { deviceId: device.id, name: device.name, kind: device.kind, address: device.address };
      return { ...base, ...(ruleOut(pkg, device) ?? { selectable: false, checked: false, reason: 'Checking', current: null, checking: true }) };
    });
  }

  async function targetsFor(packageId: string, signal: AbortSignal): Promise<FirmwareTarget[]> {
    const pkg = packages.get(packageId);
    if (!pkg) throw new Error('Choose the firmware file again');
    const devices = await options.devices();
    return Promise.all(devices.map(async device => {
      const base = { deviceId: device.id, name: device.name, kind: device.kind, address: device.address };
      const eligibility = await judge(pkg, device, signal);
      return { ...base, ...eligibility };
    }));
  }

  type Eligibility = Omit<FirmwareTarget, 'deviceId' | 'name' | 'kind' | 'address'>;

  /** Why a device can't take this file, as far as is known without asking it. */
  function ruleOut(pkg: FirmwarePackage, device: FirmwareDevice): Eligibility | null {
    const none = (reason: string) => ({ selectable: false, checked: false, reason, current: null });
    if (pkg.problems.length) return none(pkg.problems[0]!);
    if (device.kind !== pkg.kind) return none(pkg.kind + ' file. ' + device.name + ' is ' + aKind(device.kind, 'another kind of device') + '.');
    if (!device.online || !device.address) return none('Offline');
    return null;
  }

  async function judge(pkg: FirmwarePackage, device: FirmwareDevice, signal: AbortSignal): Promise<Eligibility> {
    const ruled = ruleOut(pkg, device);
    if (ruled) return ruled;
    const none = (reason: string, current: DeviceUpdateInfo | null = null) => ({ selectable: false, checked: false, reason, current });
    const current = await readPage(device.address, port, signal);
    if (!current) return none('Can’t reach its update page');
    if (current.hardware !== pkg.family) return none('This device is ' + (current.hardware ?? 'unknown hardware') + '. The file is for ' + pkg.family + '.', current);
    const onVersion = Boolean(pkg.version && current.osVersion === pkg.version);
    return { selectable: true, checked: !onVersion, reason: onVersion ? 'Already on this version' : null, current, ...panelNote(device) };
  }

  // What the row says about an RCP's panel settings before anything is sent.
  function panelNote(device: FirmwareDevice): { panel?: string } {
    if (device.kind !== 'RCP' || !options.panel) return {};
    const count = options.panel.count(device);
    return { panel: count ? 'Keeps its ' + count + (count === 1 ? ' panel setting' : ' panel settings') : 'Its panel settings haven’t been read, so they aren’t put back' };
  }

  async function runOne(job: FirmwareJob, progress: FirmwareProgress, device: FirmwareDevice, pkg: FirmwarePackage & { path: string }) {
    const controller = new AbortController();
    controllers.set(device.id, controller);
    const signal = controller.signal;
    const say = (message: string) => { progress.messages = [...progress.messages.slice(-49), message]; };
    const fail = (message: string) => {
      progress.phase = 'failed'; progress.error = message; progress.result = message; progress.step = 'Failed';
      options.log({ level: 'error', message: device.name + ' update failed: ' + message });
    };
    let stopWatching: (() => void) | null = null;
    try {
      const before = await readPage(device.address, port, signal);
      if (!before) return fail('Can’t reach its update page');
      if (before.hardware !== pkg.family) return fail('This device is ' + (before.hardware ?? 'unknown hardware') + '. The file is for ' + pkg.family + '. Nothing was sent.');
      if (!device.online) return fail('Offline');
      // An RCP's panel settings are saved last thing before the file goes, so they are what the panel holds now.
      let savedPanel: unknown | null = null;
      if (device.kind === 'RCP' && options.panel) {
        try { savedPanel = await options.panel.save(device); } catch { savedPanel = null; }
        progress.panel = savedPanel ? 'Panel settings saved' : 'Its panel settings couldn’t be read, so they aren’t put back';
        options.log({ level: 'info', message: device.name + ': ' + progress.panel });
      }
      progress.phase = 'uploading'; progress.step = 'Sending file';
      stopWatching = watch(device.address, port, message => {
        const type = message.type;
        if (type === 'step' && typeof message.percent === 'string') { progress.percent = Number(message.percent); progress.step = 'Installing'; }
        else if (type === 'message' && typeof message.text === 'string') {
          const text = message.text.replace(/\s+/g, ' ').trim();
          if (text) say(text);
          if (/SWUPDATE successful/i.test(text)) { progress.phase = 'rebooting'; progress.step = 'Restarting'; progress.percent = 100; }
          if (/SWUPDATE failed|update failed/i.test(text)) { progress.phase = 'failed'; progress.error = text; }
        } else if (type === 'status' && message.status === 'FAILURE') { progress.phase = 'failed'; progress.error = 'The device reported a failed install'; }
      });
      const reply = await upload(device.address, port, pkg.path, pkg.fileName, pkg.size, signal);
      if (reply.status !== 200 || !/^\s*Ok,/.test(reply.body)) return fail('Device refused the file: ' + reply.body.replace(/\s+/g, ' ').slice(0, 120));
      progress.phase = 'installing'; progress.step = 'Installing';
      const deadline = Date.now() + REBOOT_TIMEOUT_MS;
      let after: DeviceUpdateInfo | null = null;
      while (Date.now() < deadline) {
        if ((progress.phase as string) === 'failed') return fail(progress.error ?? 'Install failed');
        await sleep(pollMs, signal);
        const now = await readPage(device.address, port, signal);
        if (now && now.bootId && now.bootId !== before.bootId) { after = now; break; }
      }
      if (!after) return fail('Didn’t come back within 8 minutes');
      progress.current = after;
      if (after.osVersion !== pkg.version) return fail('Came back on ' + (after.osVersion ?? 'unknown') + ', expected ' + pkg.version);
      if (savedPanel && options.panel) {
        progress.phase = 'restoring'; progress.step = 'Putting back panel settings'; progress.percent = null;
        try {
          const kept = await options.panel.restore(device, savedPanel, signal);
          progress.panel = kept.summary;
          options.log({ level: kept.complete ? 'info' : 'error', message: device.name + ' after ' + pkg.version + ': ' + kept.summary });
        } catch (error) {
          if (signal.aborted) throw error;
          progress.panel = 'Its panel settings weren’t put back: ' + (error instanceof Error ? error.message : String(error));
          options.log({ level: 'error', message: device.name + ': ' + progress.panel });
        }
      }
      progress.phase = 'done'; progress.step = 'Installed'; progress.percent = 100;
      progress.result = 'Installed ' + pkg.version + ', back online';
      options.log({ level: 'info', message: device.name + ' installed ' + pkg.version + ' and came back on ' + after.rootfs });
    } catch (error) {
      if (!signal.aborted) fail(error instanceof Error ? error.message : String(error));
      else fail('Cancelled');
    } finally {
      stopWatching?.();
      controllers.delete(device.id);
      if (job.targets.every(target => target.phase === 'done' || target.phase === 'failed')) job.state = 'done';
    }
  }
}
