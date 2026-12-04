import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createFirmwareService, describePackage, familyKind, fileNameKind, firstCpioEntry, parseSoftwareDescription, parseVersionPage, type FirmwareDevice, type DeviceUpdateInfo } from '../src/firmware.js';

// The sw-description is the real one from the RIO package installed on 2026-11-21, not a hand-written copy.
const swDescription = await readFile(path.resolve('test/fixtures/firmware/sw-description.txt'));

function cpioEntry(name: string, body: Buffer): Buffer {
  const nameBytes = Buffer.from(name + '\0');
  const fields = [0, 0o100644, 0, 0, 1, 0, body.length, 0, 0, 0, 0, nameBytes.length, 0];
  const header = Buffer.from('070701' + fields.map(value => value.toString(16).padStart(8, '0')).join(''), 'latin1');
  const pad = (length: number) => Buffer.alloc((4 - (length % 4)) % 4);
  const withName = Buffer.concat([header, nameBytes]);
  return Buffer.concat([withName, pad(withName.length), body, pad(body.length)]);
}

/** A package with the same layout as the real RIO file: sw-description first, then the images. */
function swuPackage(description: Buffer = swDescription, images = Buffer.alloc(4096, 7)): Buffer {
  return Buffer.concat([
    cpioEntry('sw-description', description),
    cpioEntry('sw-description.sig', Buffer.alloc(384, 1)),
    cpioEntry('cyanos-cy-rio-rev2.rootfs.ext4.gz', images),
    cpioEntry('TRAILER!!!', Buffer.alloc(0)),
  ]);
}

const rio: FirmwareDevice = { id: 'rio-1', name: 'RIO 1', kind: 'RIO', address: '10.192.10.21', online: true };
const rio2: FirmwareDevice = { id: 'rio-2', name: 'RIO 2', kind: 'RIO', address: '10.192.10.22', online: true };
const rcp: FirmwareDevice = { id: 'rcp-1', name: 'RCP 1', kind: 'RCP', address: '10.192.20.11', online: true };
const gateway: FirmwareDevice = { id: 'gw-1', name: 'Gateway 1', kind: 'Gateway', address: '10.192.30.5', online: true };

const page = (overrides: Partial<DeviceUpdateInfo> = {}): DeviceUpdateInfo => ({
  hardware: 'cy-rio-rev2', osVersion: '26.9.1', rootfs: 'rootfs2', bootId: 'boot-old', ...overrides,
});

async function tempDir() { return mkdtemp(path.join(tmpdir(), 'firmware-test-')); }

test('the real package reads as a RIO file for cy-rio-rev2', () => {
  const entry = firstCpioEntry(swuPackage());
  assert.equal(entry?.name, 'sw-description');
  const parsed = parseSoftwareDescription(entry!.body.toString('utf8'));
  assert.deepEqual(parsed.families, ['cy-rio-rev2']);
  assert.equal(parsed.version, '26.10.1');
  assert.deepEqual(parsed.revisions, ['1.0', '1.2']);
  const pkg = describePackage('cy-rio-rev2-cyanos-26.11.1rc4.swu', 1000, 'hash', swuPackage());
  assert.equal(pkg.kind, 'RIO');
  assert.deepEqual(pkg.problems, []);
  assert.match(pkg.warnings.join(' '), /26\.10\.1.*26\.11\.1rc4/);
  // The device reports the version from the file name, which is the one its post-install step records.
  assert.match(pkg.warnings.join(' '), /The device will report 26\.11\.1rc4\./);
});

test('a file that is not a Cyanview package is refused', () => {
  const pkg = describePackage('cy-rio-rev2-cyanos-26.11.1rc4.swu', 10, 'hash', Buffer.from('not an archive at all'));
  assert.equal(pkg.kind, null);
  assert.match(pkg.problems[0]!, /Not a Cyanview update file/);
});

test('a RIO package with an RCP file name is refused as a whole', () => {
  const pkg = describePackage('cy-rcp-1-cyanos-26.11.1rc4.swu', 1, 'hash', swuPackage());
  assert.match(pkg.problems.join(' '), /file name says RCP but the package is for a RIO/);
});

test('an unknown file name is refused', () => {
  const pkg = describePackage('firmware.swu', 1, 'hash', swuPackage());
  assert.match(pkg.problems.join(' '), /must start with the device/);
});

test('kinds come from the family key and the file name only', () => {
  assert.equal(familyKind('cy-rio-rev2'), 'RIO');
  assert.equal(familyKind('cy-rcp-1-50'), 'RCP');
  assert.equal(familyKind('cy-gateway-1-40'), 'Gateway');
  assert.equal(familyKind('cy-unknown-1'), null);
  assert.equal(fileNameKind('cy-gateway-1-40-cyanos.swu'), 'Gateway');
  assert.equal(fileNameKind('rio-firmware.swu'), null);
});

test('the device page is read for hardware, version, rootfs and boot id', () => {
  const info = parseVersionPage('<code>HW: cy-rio-rev2</br>\nRootfs : rootfs2</br>\nBoot ID: b38ca59f</br>\nOperating System: CyanOS 26.9.1 (CyanOS)</br>\n</code>');
  assert.deepEqual(info, { hardware: 'cy-rio-rev2', osVersion: '26.9.1', rootfs: 'rootfs2', bootId: 'b38ca59f' });
});

test('an RIO file is offered only to RIOs, and an RCP or Gateway gets no checkbox', async () => {
  const dir = await tempDir();
  const sent: string[] = [];
  const service = createFirmwareService({
    devices: async () => [rio, rcp, gateway],
    log: () => undefined,
    tempDir: dir,
    readPage: async address => (address === '10.192.10.21' ? page() : null),
    upload: async (address) => { sent.push(address); return { status: 200, body: 'Ok, file - 1 bytes.' }; },
  });
  const { id } = await service.begin();
  const bytes = swuPackage();
  await service.part({ id, index: 0, text: bytes.toString('base64') });
  const { package: pkg, targets } = await service.commit({ id, fileName: 'cy-rio-rev2-cyanos-26.11.1rc4.swu' }, new AbortController().signal);
  assert.equal(pkg.kind, 'RIO');
  const byName = Object.fromEntries(targets.map(target => [target.name, target]));
  assert.equal(byName['RIO 1']!.selectable, true);
  assert.equal(byName['RCP 1']!.selectable, false);
  assert.match(byName['RCP 1']!.reason!, /RIO file\. RCP 1 is an RCP/);
  assert.equal(byName['Gateway 1']!.selectable, false);
  assert.match(byName['Gateway 1']!.reason!, /RIO file\. Gateway 1 is a Gateway/);
  // Nothing is sent to anything on the commit or the check.
  assert.deepEqual(sent, []);
  // Choosing an RCP or Gateway is refused before any device is contacted.
  await assert.rejects(service.install({ packageId: pkg.id, deviceIds: ['rio-1', 'rcp-1'] }), /Nothing was sent. RCP 1 can’t take a RIO file/);
  assert.deepEqual(sent, []);
  service.dispose();
  await rm(dir, { recursive: true, force: true });
});

test('a RIO whose own page reports other hardware is never sent the file', async () => {
  const dir = await tempDir();
  const service = createFirmwareService({
    devices: async () => [rio],
    log: () => undefined,
    tempDir: dir,
    readPage: async () => page({ hardware: 'cy-rio-rev1' }),
    upload: async () => { throw new Error('must not upload'); },
  });
  const { id } = await service.begin();
  await service.part({ id, index: 0, text: swuPackage().toString('base64') });
  const { targets } = await service.commit({ id, fileName: 'cy-rio-rev2-cyanos-26.11.1rc4.swu' }, new AbortController().signal);
  assert.equal(targets[0]!.selectable, false);
  assert.match(targets[0]!.reason!, /This device is cy-rio-rev1/);
  service.dispose();
  await rm(dir, { recursive: true, force: true });
});

test('the selected RIOs all start at the same time', async () => {
  const dir = await tempDir();
  let started = 0;
  let release!: () => void;
  const everyoneStarted = new Promise<void>(resolve => { release = resolve; });
  const service = createFirmwareService({
    devices: async () => [rio, rio2],
    log: () => undefined,
    tempDir: dir,
    pollMs: 1,
    readPage: async (address) => {
      // Before the reboot, each device reports its old boot id; after, a new one and the new version.
      if (address === '10.192.10.21' || address === '10.192.10.22') return page({ bootId: started >= 2 ? 'boot-new' : 'boot-old', osVersion: started >= 2 ? '26.11.1rc4' : '26.9.1' });
      return null;
    },
    watch: () => () => undefined,
    upload: async () => {
      started += 1;
      // Each upload waits for the other: this resolves only if both are in flight together.
      if (started === 2) release();
      await everyoneStarted;
      return { status: 200, body: 'Ok, cy-rio-rev2-cyanos-26.11.1rc4.swu - 207083522 bytes.' };
    },
  });
  const { id } = await service.begin();
  await service.part({ id, index: 0, text: swuPackage().toString('base64') });
  const { package: pkg } = await service.commit({ id, fileName: 'cy-rio-rev2-cyanos-26.11.1rc4.swu' }, new AbortController().signal);
  const started2 = await service.install({ packageId: pkg.id, deviceIds: ['rio-1', 'rio-2'] });
  assert.equal(started2.targets, 2);
  // Wait for both to finish, then read the job.
  let job = service.status(started2.jobId);
  for (let i = 0; i < 200 && job?.state !== 'done'; i++) { await new Promise(resolve => setTimeout(resolve, 20)); job = service.status(started2.jobId); }
  assert.equal(job?.state, 'done');
  assert.deepEqual(job!.targets.map(target => target.phase), ['done', 'done']);
  assert.equal(job!.targets[0]!.result, 'Installed 26.11.1rc4, back online');
  service.dispose();
  await rm(dir, { recursive: true, force: true });
});

test('one device failing leaves the others going on', async () => {
  const dir = await tempDir();
  let bootChanged = false;
  const service = createFirmwareService({
    devices: async () => [rio, rio2],
    log: () => undefined,
    tempDir: dir,
    pollMs: 1,
    readPage: async (address) => {
      if (address === '10.192.10.21') return page({ bootId: bootChanged ? 'boot-new' : 'boot-old', osVersion: bootChanged ? '26.11.1rc4' : '26.9.1' });
      if (address === '10.192.10.22') return page({ bootId: bootChanged ? 'boot-new' : 'boot-old', osVersion: bootChanged ? '26.11.1rc4' : '26.9.1' });
      return null;
    },
    watch: () => () => undefined,
    upload: async address => {
      if (address === '10.192.10.22') return { status: 500, body: 'Upload failed' };
      bootChanged = true;
      return { status: 200, body: 'Ok, x - 1 bytes.' };
    },
  });
  const { id } = await service.begin();
  await service.part({ id, index: 0, text: swuPackage().toString('base64') });
  const { package: pkg } = await service.commit({ id, fileName: 'cy-rio-rev2-cyanos-26.11.1rc4.swu' }, new AbortController().signal);
  const { jobId } = await service.install({ packageId: pkg.id, deviceIds: ['rio-1', 'rio-2'] });
  let job = service.status(jobId);
  for (let i = 0; i < 200 && job?.state !== 'done'; i++) { await new Promise(resolve => setTimeout(resolve, 20)); job = service.status(jobId); }
  assert.equal(job?.targets[0]?.phase, 'done');
  assert.equal(job?.targets[1]?.phase, 'failed');
  assert.match(job!.targets[1]!.error!, /Device refused the file: Upload failed/);
  service.dispose();
  await rm(dir, { recursive: true, force: true });
});

test('the file arrives in parts and the temporary copy is removed after the install', async () => {
  const dir = await tempDir();
  const bytes = swuPackage(swDescription, Buffer.alloc(200000, 9));
  let rebooted = false;
  const service = createFirmwareService({
    devices: async () => [rio],
    log: () => undefined,
    tempDir: dir,
    pollMs: 1,
    readPage: async () => page({ bootId: rebooted ? 'boot-new' : 'boot-old', osVersion: rebooted ? '26.11.1rc4' : '26.9.1' }),
    watch: () => () => undefined,
    upload: async () => { rebooted = true; return { status: 200, body: 'Ok, x - 1 bytes.' }; },
  });
  const { id } = await service.begin();
  const encoded = bytes.toString('base64');
  const parts = Math.ceil(encoded.length / 60000);
  for (let index = 0; index < parts; index++) await service.part({ id, index, text: encoded.slice(index * 60000, (index + 1) * 60000) });
  const { package: pkg } = await service.commit({ id, fileName: 'cy-rio-rev2-cyanos-26.11.1rc4.swu' }, new AbortController().signal);
  assert.equal(pkg.size, bytes.length);
  assert.equal(pkg.sha256.length, 64);
  const { jobId } = await service.install({ packageId: pkg.id, deviceIds: ['rio-1'] });
  let job = service.status(jobId);
  for (let i = 0; i < 200 && job?.state !== 'done'; i++) { await new Promise(resolve => setTimeout(resolve, 20)); job = service.status(jobId); }
  assert.equal(job?.targets[0]?.phase, 'done');
  assert.deepEqual(await readdir(dir), []);
  service.dispose();
  await rm(dir, { recursive: true, force: true });
});

test('an out-of-order or oversized part is refused', async () => {
  const dir = await tempDir();
  const service = createFirmwareService({ devices: async () => [], log: () => undefined, tempDir: dir });
  const { id } = await service.begin();
  await assert.rejects(service.part({ id, index: 1, text: 'AAAA' }), /out of order/);
  await assert.rejects(service.part({ id, index: 0, text: 'not base64!' }), /Invalid file part/);
  service.dispose();
  await rm(dir, { recursive: true, force: true });
});

// The real RCP package's sw-description (cy-rcp-cyanos-26.11.1rc4.swu, Dec 3, 2026). Its family is plain cy-rcp.
const rcpDescription = await readFile(path.resolve('test/fixtures/firmware/sw-description-rcp.txt'));
const rcpPage = (overrides: Partial<DeviceUpdateInfo> = {}): DeviceUpdateInfo => ({
  hardware: 'cy-rcp', osVersion: '26.11.1rc1', rootfs: 'rootfs1', bootId: 'boot-old', ...overrides,
});

test('the real RCP package reads as an RCP file for cy-rcp, a family with no suffix', () => {
  const pkg = describePackage('cy-rcp-cyanos-26.11.1rc4.swu', 205939200, 'hash', swuPackage(rcpDescription));
  assert.equal(pkg.family, 'cy-rcp');
  assert.equal(pkg.kind, 'RCP');
  assert.equal(pkg.version, '26.11.1rc4');
  assert.deepEqual(pkg.problems, []);
  assert.equal(familyKind('cy-rcp'), 'RCP');
  assert.equal(familyKind('CY-RCP'), 'RCP');
  assert.equal(familyKind('cy-rio'), 'RIO');
  assert.equal(familyKind('cy-rcpx'), null);
  assert.equal(familyKind('cy-riot-1'), null);
  assert.equal(fileNameKind('cy-rcp-cyanos-26.11.1rc4.swu'), 'RCP');
});

test('an RCP file is offered only to RCPs, and an RCP on it already is offered unticked', async () => {
  const dir = await tempDir();
  const sent: string[] = [];
  const rcp2: FirmwareDevice = { id: 'rcp-2', name: 'RCP 2', kind: 'RCP', address: '10.192.20.12', online: true };
  const service = createFirmwareService({
    devices: async () => [rio, rcp, rcp2, gateway],
    log: () => undefined,
    tempDir: dir,
    readPage: async address => address === rcp.address ? rcpPage() : address === rcp2.address ? rcpPage({ osVersion: '26.11.1rc4' }) : null,
    upload: async address => { sent.push(address); return { status: 200, body: 'Ok' }; },
  });
  const { id } = await service.begin();
  await service.part({ id, index: 0, text: swuPackage(rcpDescription).toString('base64') });
  const { package: pkg, targets } = await service.commit({ id, fileName: 'cy-rcp-cyanos-26.11.1rc4.swu' }, new AbortController().signal);
  assert.equal(pkg.kind, 'RCP');
  const byName = Object.fromEntries(targets.map(target => [target.name, target]));
  assert.deepEqual([byName['RCP 1']!.selectable, byName['RCP 1']!.checked, byName['RCP 1']!.reason], [true, true, null]);
  assert.deepEqual([byName['RCP 2']!.selectable, byName['RCP 2']!.checked, byName['RCP 2']!.reason], [true, false, 'Already on this version']);
  assert.match(byName['RIO 1']!.reason!, /RCP file\. RIO 1 is a RIO/);
  assert.match(byName['Gateway 1']!.reason!, /RCP file\. Gateway 1 is a Gateway/);
  await assert.rejects(service.install({ packageId: pkg.id, deviceIds: ['rcp-1', 'rio-1'] }), /Nothing was sent. RIO 1 can’t take an RCP file/);
  assert.deepEqual(sent, []);
  service.dispose();
  await rm(dir, { recursive: true, force: true });
});

test('an RCP whose own page reports other hardware is never sent the file', async () => {
  const dir = await tempDir();
  const service = createFirmwareService({
    devices: async () => [rcp],
    log: () => undefined,
    tempDir: dir,
    readPage: async () => page(),
    upload: async () => { throw new Error('must not upload'); },
  });
  const { id } = await service.begin();
  await service.part({ id, index: 0, text: swuPackage(rcpDescription).toString('base64') });
  const { targets } = await service.commit({ id, fileName: 'cy-rcp-cyanos-26.11.1rc4.swu' }, new AbortController().signal);
  assert.equal(targets[0]!.selectable, false);
  assert.match(targets[0]!.reason!, /This device is cy-rio-rev2\. The file is for cy-rcp\./);
  service.dispose();
  await rm(dir, { recursive: true, force: true });
});

/** A package split as the page splits it, in parts of `partBytes`, each as base64. */
function parts(bytes: Buffer, partBytes: number) {
  return Array.from({ length: Math.ceil(bytes.length / partBytes) }, (_, index) => bytes.subarray(index * partBytes, (index + 1) * partBytes).toString('base64'));
}

test('parts that arrive out of order, several at once, make the same file', async () => {
  const dir = await tempDir();
  const bytes = swuPackage(rcpDescription, Buffer.from(Array.from({ length: 50_000 }, (_, i) => (i * 7) & 0xff)));
  const service = createFirmwareService({ devices: async () => [rcp], log: () => undefined, tempDir: dir, readPage: async () => rcpPage() });
  const text = parts(bytes, 3000);
  const begun = await service.begin({ fileName: 'cy-rcp-cyanos-26.11.1rc4.swu', size: bytes.length, partBytes: 3000, text: text[0]! });
  assert.ok(begun.id);
  assert.equal(begun.targets[0]!.checking, true);
  const rest = text.map((_, index) => index).slice(1).reverse();
  await Promise.all(rest.map(index => service.part({ id: begun.id!, index, text: text[index]! })));
  const { package: pkg } = await service.commit({ id: begun.id!, fileName: 'cy-rcp-cyanos-26.11.1rc4.swu' }, new AbortController().signal);
  assert.equal(pkg.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.equal(pkg.size, bytes.length);
  service.dispose();
  await rm(dir, { recursive: true, force: true });
});

test('a part that never arrived is found at the commit, and nothing is kept or offered', async () => {
  const dir = await tempDir();
  const bytes = swuPackage(rcpDescription, Buffer.alloc(20_000, 5));
  const service = createFirmwareService({ devices: async () => [rcp], log: () => undefined, tempDir: dir, readPage: async () => rcpPage() });
  const text = parts(bytes, 3000);
  const begun = await service.begin({ fileName: 'cy-rcp-cyanos-26.11.1rc4.swu', size: bytes.length, partBytes: 3000, text: text[0]! });
  for (let index = 1; index < text.length; index++) if (index !== 3) await service.part({ id: begun.id!, index, text: text[index]! });
  await assert.rejects(service.commit({ id: begun.id!, fileName: 'cy-rcp-cyanos-26.11.1rc4.swu' }, new AbortController().signal), new RegExp('Part 4 of ' + text.length + ' of the file didn’t arrive'));
  await assert.rejects(service.install({ packageId: begun.package!.id, deviceIds: ['rcp-1'] }), /Choose the firmware file again/);
  for (let i = 0; i < 40 && (await readdir(dir)).length > 0; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(await readdir(dir), []);
  service.dispose();
  await rm(dir, { recursive: true, force: true });
});

test('a part of the wrong size, or past the end of the file, is refused', async () => {
  const dir = await tempDir();
  const bytes = swuPackage(rcpDescription, Buffer.alloc(10_000, 5));
  const service = createFirmwareService({ devices: async () => [], log: () => undefined, tempDir: dir });
  const text = parts(bytes, 3000);
  const begun = await service.begin({ fileName: 'cy-rcp-cyanos-26.11.1rc4.swu', size: bytes.length, partBytes: 3000, text: text[0]! });
  await assert.rejects(service.part({ id: begun.id!, index: 1, text: Buffer.alloc(2999).toString('base64') }), /Invalid file part/);
  await assert.rejects(service.part({ id: begun.id!, index: text.length, text: text[1]! }), /Invalid file part/);
  await assert.rejects(service.part({ id: begun.id!, index: -1, text: text[1]! }), /Invalid file part/);
  await assert.rejects(service.begin({ fileName: 'cy-rcp-cyanos-26.11.1rc4.swu', size: 1, text: 'AAAA' }), /already being sent/);
  service.dispose();
  await rm(dir, { recursive: true, force: true });
});

test('a file whose first part shows it can’t be used is not sent at all, and every device says why', async () => {
  const dir = await tempDir();
  const service = createFirmwareService({ devices: async () => [rio, rcp], log: () => undefined, tempDir: dir, readPage: async () => { throw new Error('must not read'); } });
  // An RCP package named as a RIO file.
  const bytes = swuPackage(rcpDescription);
  const begun = await service.begin({ fileName: 'cy-rio-rev2-cyanos-26.11.1rc4.swu', size: bytes.length, text: bytes.toString('base64') });
  assert.equal(begun.id, null);
  assert.match(begun.package!.problems.join(' '), /file name says RIO but the package is for an RCP/);
  assert.deepEqual(begun.targets.map(target => target.selectable), [false, false]);
  assert.deepEqual(await readdir(dir).catch(() => []), []);
  await assert.rejects(service.begin({ fileName: 'notes.txt', size: 4, text: 'AAAA' }), /Choose a \.swu file/);
  await assert.rejects(service.begin({ fileName: 'cy-rcp-cyanos-26.11.1rc4.swu', size: 400 * 1024 * 1024, text: 'AAAA' }), /too large/);
  service.dispose();
  await rm(dir, { recursive: true, force: true });
});

test('a transfer left behind, by a reload or a failed part, gives way to a new file', async () => {
  const dir = await tempDir();
  const bytes = swuPackage(rcpDescription, Buffer.alloc(10_000, 5));
  const service = createFirmwareService({ devices: async () => [], log: () => undefined, tempDir: dir, transferIdleMs: 30 });
  const text = parts(bytes, 3000);
  const first = await service.begin({ fileName: 'cy-rcp-cyanos-26.11.1rc4.swu', size: bytes.length, partBytes: 3000, text: text[0]! });
  await assert.rejects(service.begin({ fileName: 'cy-rcp-cyanos-26.11.1rc4.swu', size: bytes.length, partBytes: 3000, text: text[0]! }), /already being sent/);
  await new Promise(resolve => setTimeout(resolve, 60));
  const second = await service.begin({ fileName: 'cy-rcp-cyanos-26.11.1rc4.swu', size: bytes.length, partBytes: 3000, text: text[0]! });
  await assert.rejects(service.part({ id: first.id!, index: 1, text: text[1]! }), /expired/);
  for (let index = 1; index < text.length; index++) await service.part({ id: second.id!, index, text: text[index]! });
  const { package: pkg } = await service.commit({ id: second.id!, fileName: 'cy-rcp-cyanos-26.11.1rc4.swu' }, new AbortController().signal);
  assert.equal(pkg.size, bytes.length);
  // Only the second file's copy is left.
  for (let i = 0; i < 40 && (await readdir(dir)).length > 1; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal((await readdir(dir)).length, 1);
  service.dispose();
  await rm(dir, { recursive: true, force: true });
});

test('a worker that stops removes every copy of a file before it goes, sent or still arriving', async () => {
  const dir = await tempDir();
  const bytes = swuPackage(rcpDescription, Buffer.alloc(10_000, 5));
  const text = parts(bytes, 3000);
  const service = createFirmwareService({ devices: async () => [rcp], log: () => undefined, tempDir: dir, readPage: async () => rcpPage() });
  // One file committed and waiting for Install, as when the operator chose a file and then didn't install it.
  const first = await service.begin({ fileName: 'cy-rcp-cyanos-26.11.1rc4.swu', size: bytes.length, partBytes: 3000, text: text[0]! });
  for (let index = 1; index < text.length; index++) await service.part({ id: first.id!, index, text: text[index]! });
  await service.commit({ id: first.id!, fileName: 'cy-rcp-cyanos-26.11.1rc4.swu' }, new AbortController().signal);
  assert.equal((await readdir(dir)).length, 1);
  await service.dispose();
  assert.deepEqual(await readdir(dir), []);
  // And one still arriving.
  const second = createFirmwareService({ devices: async () => [rcp], log: () => undefined, tempDir: dir, readPage: async () => rcpPage() });
  const begun = await second.begin({ fileName: 'cy-rcp-cyanos-26.11.1rc4.swu', size: bytes.length, partBytes: 3000, text: text[0]! });
  await second.part({ id: begun.id!, index: 1, text: text[1]! });
  assert.equal((await readdir(dir)).length, 1);
  await second.dispose();
  assert.deepEqual(await readdir(dir), []);
  await rm(dir, { recursive: true, force: true });
});

// Gateway 1 (CY-GATEWAY-10-54, Dec 4, 2026): the real Gateway package's sw-description (cy-gateway-pc-x86-64-cyanos-26.11.1rc4.swu),
// and the page its own System Update page served on port 8080, with its machine and boot ids replaced.
const gatewayDescription = await readFile(path.resolve('test/fixtures/firmware/sw-description-gateway.txt'));
const gatewayVersionPage = await readFile(path.resolve('test/fixtures/firmware/version-gateway.html'), 'utf8');
// The cy-gateway-all software package (cy-gateway-all_26.7.1rc1-07525d43-r0_armhf.swu). Its own script installs it on RCPs and RIOs.
const gatewayAllDescription = await readFile(path.resolve('test/fixtures/firmware/sw-description-gateway-all.txt'));
const gatewayPage = (overrides: Partial<DeviceUpdateInfo> = {}): DeviceUpdateInfo => ({ ...parseVersionPage(gatewayVersionPage), ...overrides });

test('the real Gateway package reads as a Gateway file for cy-gateway-pc-x86-64, laid out for its SSD', () => {
  const entry = firstCpioEntry(swuPackage(gatewayDescription));
  const parsed = parseSoftwareDescription(entry!.body.toString('utf8'));
  assert.deepEqual(parsed.families, ['cy-gateway-pc-x86-64']);
  assert.equal(parsed.version, '26.10.1');
  assert.deepEqual(parsed.revisions, ['1.0', '1.2']);
  const pkg = describePackage('cy-gateway-pc-x86-64-cyanos-26.11.1rc4.swu', 193155072, 'hash', swuPackage(gatewayDescription));
  assert.equal(pkg.family, 'cy-gateway-pc-x86-64');
  assert.equal(pkg.kind, 'Gateway');
  assert.equal(pkg.version, '26.11.1rc4');
  assert.deepEqual(pkg.problems, []);
  assert.match(pkg.warnings.join(' '), /The device will report 26\.11\.1rc4\./);
  assert.equal(fileNameKind('cy-gateway-pc-x86-64-cyanos-26.11.1rc4.swu'), 'Gateway');
  // The Gateway's file named for another kind, or another kind's file named for a Gateway, goes nowhere.
  assert.match(describePackage('cy-rcp-cyanos-26.11.1rc4.swu', 1, 'hash', swuPackage(gatewayDescription)).problems.join(' '), /file name says RCP but the package is for a Gateway/);
  assert.match(describePackage('cy-gateway-pc-x86-64-cyanos-26.11.1rc4.swu', 1, 'hash', swuPackage(rcpDescription)).problems.join(' '), /file name says Gateway but the package is for an RCP/);
});

test('the real Gateway page is read for hardware, version, rootfs and boot id among hostnamectl’s lines', () => {
  assert.deepEqual(parseVersionPage(gatewayVersionPage), { hardware: 'cy-gateway-pc-x86-64', osVersion: '26.7.1rc2', rootfs: 'rootfs1', bootId: '4c431bef0000000000000000000000aa' });
});

test('the cy-gateway-all software package is no Gateway file, and no device is offered it or contacted', async () => {
  const bytes = swuPackage(gatewayAllDescription);
  const pkg = describePackage('cy-gateway-all_26.7.1rc1-07525d43-r0_armhf.swu', 12840960, 'hash', bytes);
  assert.equal(pkg.kind, null);
  assert.equal(pkg.family, null);
  assert.deepEqual(pkg.problems, ['This file updates the cy-gateway-all software, not CyanOS, and names no hardware a device can be checked against, so it isn’t sent. Choose the device’s CyanOS file (cy-…-cyanos-….swu).']);
  // A file that can't be sent says nothing about what a device would report.
  assert.deepEqual(pkg.warnings, []);
  const dir = await tempDir();
  const service = createFirmwareService({ devices: async () => [rio, rcp, gateway], log: () => undefined, tempDir: dir, readPage: async () => { throw new Error('must not read'); }, upload: async () => { throw new Error('must not upload'); } });
  const begun = await service.begin({ fileName: 'cy-gateway-all_26.7.1rc1-07525d43-r0_armhf.swu', size: bytes.length, text: bytes.toString('base64') });
  assert.equal(begun.id, null);
  assert.deepEqual(begun.targets.map(target => [target.name, target.selectable, target.reason]), [rio, rcp, gateway].map(device => [device.name, false, pkg.problems[0]]));
  // Install is refused too: no part of it was kept, so there is nothing to send.
  await assert.rejects(service.install({ packageId: begun.package!.id, deviceIds: ['gw-1'] }));
  assert.deepEqual(await readdir(dir).catch(() => []), []);
  service.dispose();
  await rm(dir, { recursive: true, force: true });
});

test('a Gateway file is offered only to a Gateway whose own page says cy-gateway-pc-x86-64', async () => {
  const dir = await tempDir();
  const read: string[] = [], sent: string[] = [];
  const gateway2: FirmwareDevice = { id: 'gw-2', name: 'Gateway 2', kind: 'Gateway', address: '10.192.30.6', online: true };
  const gateway3: FirmwareDevice = { id: 'gw-3', name: 'Gateway 3', kind: 'Gateway', address: '10.192.30.7', online: true };
  const service = createFirmwareService({
    devices: async () => [rio, rcp, gateway, gateway2, gateway3],
    log: () => undefined,
    tempDir: dir,
    readPage: async address => {
      read.push(address);
      return address === gateway.address ? gatewayPage() : address === gateway2.address ? gatewayPage({ hardware: 'cy-gateway-arm' }) : address === gateway3.address ? gatewayPage({ osVersion: '26.11.1rc4' }) : null;
    },
    upload: async address => { sent.push(address); return { status: 200, body: 'Ok' }; },
  });
  const bytes = swuPackage(gatewayDescription);
  const begun = await service.begin({ fileName: 'cy-gateway-pc-x86-64-cyanos-26.11.1rc4.swu', size: bytes.length, text: bytes.toString('base64') });
  assert.equal(begun.package?.kind, 'Gateway');
  const { package: pkg, targets } = await service.commit({ id: begun.id!, fileName: 'cy-gateway-pc-x86-64-cyanos-26.11.1rc4.swu' }, new AbortController().signal);
  const byName = Object.fromEntries(targets.map(target => [target.name, target]));
  assert.deepEqual([byName['Gateway 1']!.selectable, byName['Gateway 1']!.checked, byName['Gateway 1']!.reason, byName['Gateway 1']!.current?.osVersion], [true, true, null, '26.7.1rc2']);
  assert.deepEqual([byName['Gateway 2']!.selectable, byName['Gateway 2']!.reason], [false, 'This device is cy-gateway-arm. The file is for cy-gateway-pc-x86-64.']);
  assert.deepEqual([byName['Gateway 3']!.selectable, byName['Gateway 3']!.checked, byName['Gateway 3']!.reason], [true, false, 'Already on this version']);
  assert.equal(byName['RIO 1']!.reason, 'Gateway file. RIO 1 is a RIO.');
  assert.equal(byName['RCP 1']!.reason, 'Gateway file. RCP 1 is an RCP.');
  // Only the Gateways' pages were read; the RIO and RCP are ruled out by kind.
  assert.deepEqual(read.sort(), [gateway.address, gateway2.address, gateway3.address]);
  await assert.rejects(service.install({ packageId: pkg.id, deviceIds: ['gw-1', 'rcp-1'] }), /Nothing was sent\. RCP 1 can’t take a Gateway file/);
  assert.deepEqual(sent, []);
  service.dispose();
  await rm(dir, { recursive: true, force: true });
});
