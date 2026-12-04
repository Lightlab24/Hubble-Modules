import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createFirmwareService, FIRMWARE_PART_BYTES, type FirmwareDevice } from '../src/firmware.js';
import { fakeUpdatePage as fakeRio, redirectUpdatePages } from './fake-update-page.js';

// Each device is a stand-in for its System Update page (test/fake-update-page.ts), speaking the same HTTP and WebSocket
// traffic the real capture showed. The network code under test (multipart framing, the page reader and the progress
// socket) runs for real.
const swDescription = await readFile(path.resolve('test/fixtures/firmware/sw-description.txt'));

function cpioEntry(name: string, body: Buffer): Buffer {
  const nameBytes = Buffer.from(name + '\0');
  const fields = [0, 0o100644, 0, 0, 1, 0, body.length, 0, 0, 0, 0, nameBytes.length, 0];
  const header = Buffer.from('070701' + fields.map(value => value.toString(16).padStart(8, '0')).join(''), 'latin1');
  const pad = (length: number) => Buffer.alloc((4 - (length % 4)) % 4);
  const withName = Buffer.concat([header, nameBytes]);
  return Buffer.concat([withName, pad(withName.length), body, pad(body.length)]);
}

const packageBytes = Buffer.concat([
  cpioEntry('sw-description', swDescription),
  cpioEntry('sw-description.sig', Buffer.alloc(384, 1)),
  cpioEntry('cyanos-cy-rio-rev2.rootfs.ext4.gz', Buffer.from(Array.from({ length: 900_000 }, (_, i) => (i * 31) & 0xff))),
  cpioEntry('TRAILER!!!', Buffer.alloc(0)),
]);
const packageSha = createHash('sha256').update(packageBytes).digest('hex');

/** The file goes up in order, in parts of 60,000 characters, as pages before 0.6.4 sent it. */
async function sendPackage(service: ReturnType<typeof createFirmwareService>, id: string) {
  const encoded = packageBytes.toString('base64');
  for (let index = 0; index * 60000 < encoded.length; index++) await service.part({ id, index, text: encoded.slice(index * 60000, (index + 1) * 60000) });
}

async function waitForJob(service: ReturnType<typeof createFirmwareService>, jobId: string) {
  for (let i = 0; i < 400; i++) {
    const job = service.status(jobId);
    if (job?.state === 'done') return job;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error('The install did not finish');
}

test('a real RIO page takes the file, reports progress and comes back on the new version', async () => {
  const rio = await fakeRio();
  const dir = await mkdtemp(path.join(tmpdir(), 'firmware-device-'));
  const progress: string[] = [];
  const service = createFirmwareService({
    devices: async (): Promise<FirmwareDevice[]> => [{ id: 'rio-1', name: 'RIO 1', kind: 'RIO', address: rio.address, online: true }],
    log: () => undefined,
    port: rio.port,
    tempDir: dir,
    pollMs: 50,
  });
  try {
    const { id } = await service.begin();
    const encoded = packageBytes.toString('base64');
    for (let index = 0; index * 60000 < encoded.length; index++) await service.part({ id, index, text: encoded.slice(index * 60000, (index + 1) * 60000) });
    const { package: pkg, targets } = await service.commit({ id, fileName: 'cy-rio-rev2-cyanos-26.11.1rc4.swu' }, new AbortController().signal);
    assert.equal(pkg.sha256, packageSha);
    assert.equal(targets[0]!.selectable, true);
    assert.equal(targets[0]!.checked, true);
    assert.equal(targets[0]!.current?.osVersion, '26.9.1');
    const started = await service.install({ packageId: pkg.id, deviceIds: ['rio-1'] });
    const job = await waitForJob(service, started.jobId);
    progress.push(...job.targets[0]!.messages);
    assert.equal(job.targets[0]!.phase, 'done', job.targets[0]!.error ?? '');
    assert.equal(job.targets[0]!.result, 'Installed 26.11.1rc4, back online');
    // The device received the whole file, byte for byte, in one multipart upload.
    assert.equal(rio.uploads.length, 1);
    assert.equal(rio.uploads[0]!.bytes, packageBytes.length);
    assert.equal(rio.uploads[0]!.sha256, packageSha);
    assert.equal(rio.uploads[0]!.fileName, 'cy-rio-rev2-cyanos-26.11.1rc4.swu');
    assert.ok(rio.uploads[0]!.contentLength > packageBytes.length);
    assert.ok(progress.some(text => /SWUPDATE successful/.test(text)), 'the progress messages were read');
    // The temporary copy is removed once the install is over. The job reads done as soon as its
    // last device finishes, a moment before the copy is deleted, so wait for it to go.
    for (let i = 0; i < 40 && (await readdir(dir)).length > 0; i++) await new Promise(resolve => setTimeout(resolve, 25));
    assert.deepEqual(await readdir(dir), []);
  } finally {
    service.dispose();
    await rio.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('a device that refuses the file reports why, and nothing else is sent to it', async () => {
  const rio = await fakeRio({ reject: true });
  const dir = await mkdtemp(path.join(tmpdir(), 'firmware-device-'));
  const service = createFirmwareService({
    devices: async (): Promise<FirmwareDevice[]> => [{ id: 'rio-1', name: 'RIO 1', kind: 'RIO', address: rio.address, online: true }],
    log: () => undefined,
    port: rio.port,
    tempDir: dir,
    pollMs: 50,
  });
  try {
    const { id } = await service.begin();
    await sendPackage(service, id);
    const { package: pkg } = await service.commit({ id, fileName: 'cy-rio-rev2-cyanos-26.11.1rc4.swu' }, new AbortController().signal);
    const started = await service.install({ packageId: pkg.id, deviceIds: ['rio-1'] });
    const job = await waitForJob(service, started.jobId);
    assert.equal(job.targets[0]!.phase, 'failed');
    assert.match(job.targets[0]!.error!, /Device refused the file: Upload failed/);
    // The one attempt reached the device, which refused it. Nothing was retried on another path.
    assert.equal(rio.uploads.length, 1);
  } finally {
    service.dispose();
    await rio.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('an RCP is never contacted with a RIO file', async () => {
  const rcp = await fakeRio();
  const dir = await mkdtemp(path.join(tmpdir(), 'firmware-device-'));
  const service = createFirmwareService({
    devices: async (): Promise<FirmwareDevice[]> => [{ id: 'rcp-1', name: 'RCP 1', kind: 'RCP', address: rcp.address, online: true }],
    log: () => undefined,
    port: rcp.port,
    tempDir: dir,
    pollMs: 50,
  });
  try {
    const { id } = await service.begin();
    await sendPackage(service, id);
    const { package: pkg, targets } = await service.commit({ id, fileName: 'cy-rio-rev2-cyanos-26.11.1rc4.swu' }, new AbortController().signal);
    assert.equal(targets[0]!.selectable, false);
    await assert.rejects(service.install({ packageId: pkg.id, deviceIds: ['rcp-1'] }), /Nothing was sent/);
    assert.equal(rcp.requests, 0, 'the RCP received no request at all');
  } finally {
    service.dispose();
    await rcp.close();
    await rm(dir, { recursive: true, force: true });
  }
});


// The real RCP package's sw-description (cy-rcp-cyanos-26.11.1rc4.swu, Dec 3, 2026): its family is plain cy-rcp.
const rcpDescription = await readFile(path.resolve('test/fixtures/firmware/sw-description-rcp.txt'));
const rcpBytes = Buffer.concat([
  cpioEntry('sw-description', rcpDescription),
  cpioEntry('sw-description.sig', Buffer.alloc(384, 1)),
  cpioEntry('cyanos-cy-rcp.rootfs.ext4.gz', Buffer.from(Array.from({ length: 1_300_000 }, (_, i) => (i * 17 + 3) & 0xff))),
  cpioEntry('TRAILER!!!', Buffer.alloc(0)),
]);

test('an RCP takes an RCP file sent in parts six at a time, in any order, and comes back on the new version', async () => {
  const rcp = await fakeRio({ hardware: 'cy-rcp', version: '26.11.1rc1', installs: '26.11.1rc4' });
  const rio = await fakeRio();
  const dir = await mkdtemp(path.join(tmpdir(), 'firmware-device-'));
  const pagesRead: string[] = [];
  const service = createFirmwareService({
    devices: async (): Promise<FirmwareDevice[]> => [
      { id: 'rcp-1', name: 'RCP 1', kind: 'RCP', address: 'rcp.test', online: true },
      { id: 'rio-1', name: 'RIO 1', kind: 'RIO', address: 'rio.test', online: true },
    ],
    log: () => undefined,
    tempDir: dir,
    pollMs: 50,
    // Each stand-in has its own port; the service is told the address the plan has.
    ...redirectUpdatePages(address => { pagesRead.push(address); return address === 'rcp.test' ? rcp : address === 'rio.test' ? rio : undefined; }),
  });
  try {
    const part = (index: number) => rcpBytes.subarray(index * FIRMWARE_PART_BYTES, (index + 1) * FIRMWARE_PART_BYTES).toString('base64');
    const count = Math.ceil(rcpBytes.length / FIRMWARE_PART_BYTES);
    assert.ok(count >= 7, 'enough parts for several to be in flight');
    // The first part describes the file: it is for an RCP, and the RCP is listed before the rest is sent.
    const begun = await service.begin({ fileName: 'cy-rcp-cyanos-26.11.1rc4.swu', size: rcpBytes.length, text: part(0) });
    assert.ok(begun.id);
    assert.equal(begun.package?.kind, 'RCP');
    assert.equal(begun.package?.family, 'cy-rcp');
    assert.equal(begun.package?.ready, false);
    assert.deepEqual(begun.targets.map(target => [target.name, target.checking ?? false, target.reason]), [['RCP 1', true, 'Checking'], ['RIO 1', false, 'RCP file. RIO 1 is a RIO.']]);
    const checked = service.targets(begun.package!.id, new AbortController().signal);
    // The rest, six at a time and last part first.
    const order = Array.from({ length: count - 1 }, (_, i) => count - 1 - i);
    for (let i = 0; i < order.length; i += 6) await Promise.all(order.slice(i, i + 6).map(index => service.part({ id: begun.id!, index, text: part(index) })));
    const targets = await checked;
    assert.equal(targets[0]!.selectable, true);
    assert.equal(targets[0]!.checked, true);
    assert.equal(targets[0]!.current?.osVersion, '26.11.1rc1');
    await assert.rejects(service.install({ packageId: begun.package!.id, deviceIds: ['rcp-1'] }), /still being sent/);
    const { package: pkg, targets: committed } = await service.commit({ id: begun.id!, fileName: 'cy-rcp-cyanos-26.11.1rc4.swu' }, new AbortController().signal);
    assert.equal(pkg.id, begun.package!.id, 'the rows the page already has stay valid');
    assert.equal(pkg.ready, true);
    assert.equal(pkg.sha256, createHash('sha256').update(rcpBytes).digest('hex'));
    assert.deepEqual(committed, targets);
    // Only the RCP's page was read, once: the RIO is ruled out by kind, and the commit reused the check.
    assert.deepEqual(pagesRead, ['rcp.test']);
    pagesRead.length = 0;
    const started = await service.install({ packageId: pkg.id, deviceIds: ['rcp-1'] });
    const job = await waitForJob(service, started.jobId);
    assert.equal(job.targets[0]!.phase, 'done', job.targets[0]!.error ?? '');
    assert.equal(job.targets[0]!.result, 'Installed 26.11.1rc4, back online');
    assert.equal(rcp.uploads.length, 1);
    assert.equal(rcp.uploads[0]!.bytes, rcpBytes.length);
    assert.equal(rcp.uploads[0]!.sha256, pkg.sha256);
    assert.equal(rcp.uploads[0]!.fileName, 'cy-rcp-cyanos-26.11.1rc4.swu');
    assert.equal(rio.requests, 0, 'the RIO received no request at all');
  } finally {
    service.dispose();
    await rcp.close();
    await rio.close();
    await rm(dir, { recursive: true, force: true });
  }
});

// The real Gateway package's sw-description (cy-gateway-pc-x86-64-cyanos-26.11.1rc4.swu), and Gateway 1's own update page
// as it served it on Dec 4, 2026. Its install writes the other rootfs, and its own post-install script restarts it there.
const gatewayDescription = await readFile(path.resolve('test/fixtures/firmware/sw-description-gateway.txt'));
const gatewayVersionPage = await readFile(path.resolve('test/fixtures/firmware/version-gateway.html'), 'utf8');
const gatewayBytes = Buffer.concat([
  cpioEntry('sw-description', gatewayDescription),
  cpioEntry('sw-description.sig', Buffer.alloc(384, 1)),
  cpioEntry('post-script.sh', Buffer.from('#!/usr/bin/env bash\n')),
  cpioEntry('cyanos-cy-gateway-pc-x86-64.rootfs.ext4.gz', Buffer.from(Array.from({ length: 1_100_000 }, (_, i) => (i * 7 + 5) & 0xff))),
  cpioEntry('TRAILER!!!', Buffer.alloc(0)),
]);

test('a Gateway takes its file through the same page, restarts onto its other rootfs, and comes back on the new version', async () => {
  const gateway = await fakeRio({ hardware: 'cy-gateway-pc-x86-64', version: '26.7.1rc2', installs: '26.11.1rc4', page: gatewayVersionPage, stepMs: 20, restartMs: 300 });
  const rcp = await fakeRio({ hardware: 'cy-rcp', version: '26.11.1rc1' });
  const dir = await mkdtemp(path.join(tmpdir(), 'firmware-device-'));
  const logged: string[] = [];
  const service = createFirmwareService({
    devices: async (): Promise<FirmwareDevice[]> => [
      { id: 'gw-1', name: 'Gateway 1', kind: 'Gateway', address: 'gateway.test', online: true },
      { id: 'rcp-1', name: 'RCP 1', kind: 'RCP', address: 'rcp.test', online: true },
    ],
    log: entry => logged.push(entry.message),
    tempDir: dir,
    pollMs: 50,
    ...redirectUpdatePages(address => address === 'gateway.test' ? gateway : address === 'rcp.test' ? rcp : undefined),
  });
  try {
    const part = (index: number) => gatewayBytes.subarray(index * FIRMWARE_PART_BYTES, (index + 1) * FIRMWARE_PART_BYTES).toString('base64');
    const count = Math.ceil(gatewayBytes.length / FIRMWARE_PART_BYTES);
    const begun = await service.begin({ fileName: 'cy-gateway-pc-x86-64-cyanos-26.11.1rc4.swu', size: gatewayBytes.length, text: part(0) });
    assert.equal(begun.package?.kind, 'Gateway');
    assert.equal(begun.package?.family, 'cy-gateway-pc-x86-64');
    assert.deepEqual(begun.targets.map(target => [target.name, target.checking ?? false, target.reason]), [['Gateway 1', true, 'Checking'], ['RCP 1', false, 'Gateway file. RCP 1 is an RCP.']]);
    for (let index = 1; index < count; index++) await service.part({ id: begun.id!, index, text: part(index) });
    const { package: pkg, targets } = await service.commit({ id: begun.id!, fileName: 'cy-gateway-pc-x86-64-cyanos-26.11.1rc4.swu' }, new AbortController().signal);
    assert.deepEqual([targets[0]!.selectable, targets[0]!.checked, targets[0]!.current], [true, true, { hardware: 'cy-gateway-pc-x86-64', osVersion: '26.7.1rc2', rootfs: 'rootfs1', bootId: '4c431bef0000000000000000000000aa' }]);
    const started = await service.install({ packageId: pkg.id, deviceIds: ['gw-1'] });
    // Every phase the page shows, in order, while the Gateway installs, restarts and comes back.
    const phases: string[] = [];
    let job = service.status(started.jobId);
    for (let i = 0; i < 400 && job?.state !== 'done'; i++) {
      const phase = job?.targets[0]?.phase;
      if (phase && phases.at(-1) !== phase) phases.push(phase);
      await new Promise(resolve => setTimeout(resolve, 5));
      job = service.status(started.jobId);
    }
    assert.equal(job?.state, 'done');
    phases.push(job!.targets[0]!.phase);
    assert.equal(job!.targets[0]!.phase, 'done', job!.targets[0]!.error ?? '');
    // A 1 MB upload over loopback is over between two looks, so only the phases that last are asserted.
    assert.deepEqual(phases.filter(phase => phase !== 'checking' && phase !== 'uploading'), ['installing', 'rebooting', 'done']);
    assert.equal(job!.targets[0]!.result, 'Installed 26.11.1rc4, back online');
    // What it runs now, from its own page once it was back: the new version, on the other rootfs, with a new boot id.
    assert.deepEqual(job!.targets[0]!.current, { hardware: 'cy-gateway-pc-x86-64', osVersion: '26.11.1rc4', rootfs: 'rootfs2', bootId: 'd3d7ca39' });
    assert.ok(logged.includes('Gateway 1 installed 26.11.1rc4 and came back on rootfs2'), logged.join('\n'));
    assert.equal(gateway.uploads.length, 1);
    assert.equal(gateway.uploads[0]!.bytes, gatewayBytes.length);
    assert.equal(gateway.uploads[0]!.sha256, createHash('sha256').update(gatewayBytes).digest('hex'));
    assert.equal(gateway.uploads[0]!.fileName, 'cy-gateway-pc-x86-64-cyanos-26.11.1rc4.swu');
    assert.equal(rcp.requests, 0, 'the RCP received no request at all');
  } finally {
    service.dispose();
    await gateway.close();
    await rcp.close();
    await rm(dir, { recursive: true, force: true });
  }
});
