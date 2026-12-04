import assert from 'node:assert/strict';
import { test } from 'node:test';
import { captureFileName, dispositionName, parseReply, startCommand, stopReasonText } from '../src/support-capture/protocol.js';

test('a status reply decodes the way Cyanview’s own page reads it', () => {
  const reply = parseReply(JSON.stringify({ ok: true, status: { phase: 'running', bytes: 18600000, max_bytes: 50000000, elapsed_ms: 161000, failures: [], warnings: ['cloud not recorded'], captures: [] }, usb: [] }));
  assert.ok(reply?.ok);
  assert.equal(reply.status?.phase, 'running');
  assert.equal(reply.status?.maxBytes, 50000000);
  assert.deepEqual(reply.status?.warnings, ['cloud not recorded']);
  const ready = parseReply(JSON.stringify({ ok: true, status: { phase: 'ready', bytes: 50000000, max_bytes: 50000000, elapsed_ms: 432000, stop_reason: 'size_limit', archive: { name: 'capture-26.11.1rc4.tar.gz', size: 50000000 }, captures: [{ id: 'a1', name: 'cap.tar', size: 9, storage: 'usb', stop_reason: 'user' }] } }));
  assert.ok(ready?.ok);
  assert.deepEqual(ready.status?.archive, { name: 'capture-26.11.1rc4.tar.gz', size: 50000000 });
  assert.deepEqual(ready.status?.captures, [{ id: 'a1', name: 'cap.tar', size: 9, usb: true, stopReason: 'user' }]);
  assert.equal(stopReasonText(ready.status!.stopReason), 'Stopped at the size limit');
});

test('a refusal keeps the unit’s own words, and the USB list reads its drives', () => {
  assert.deepEqual(parseReply('{"ok":false,"type":"start","error":"Download or delete the previous capture first"}'), { ok: false, type: 'start', error: 'Download or delete the previous capture first' });
  const usb = parseReply('{"ok":true,"type":"usb_list","devices":[{"device":"sda1","label":"STICK","mountpoint":"/media/usb0","size":32000000000}]}');
  assert.ok(usb?.ok);
  assert.deepEqual(usb.usb, [{ device: 'sda1', label: 'STICK', mountpoint: '/media/usb0', size: 32000000000 }]);
  assert.equal(parseReply('not json'), null);
});

test('the start command is checked as Cyanview checks it', () => {
  assert.deepEqual(startCommand({ filter: { mode: 'all' }, maxMb: 50 }), { command: { action: 'start', filter: { mode: 'all' }, max_mb: 50 } });
  assert.deepEqual(startCommand({ filter: { mode: 'easy', targets: [{ ip: '10.192.10.56', port: 80 }] }, maxMinutes: 10 }), { command: { action: 'start', filter: { mode: 'easy', targets: [{ ip: '10.192.10.56', port: 80 }] }, max_minutes: 10 } });
  assert.deepEqual(startCommand({ filter: { mode: 'easy', targets: [{ ip: 'camera' }] } }), { error: 'Enter the IP address of the device' });
  assert.deepEqual(startCommand({ filter: { mode: 'advanced', expr: ' ' } }), { error: 'Enter a tcpdump filter expression' });
  assert.deepEqual(startCommand({ filter: { mode: 'all' }, maxMb: 4 }), { error: 'Size limit is 5 to 3,500 MB' });
  assert.deepEqual(startCommand({ filter: { mode: 'all' }, maxMinutes: 2000 }), { error: 'Time limit is 1 to 1,440 minutes' });
});

test('a saved capture is named after the device and the unit’s own file name', () => {
  assert.equal(dispositionName('attachment; filename="capture-cy-rcp-10-56.tar.gz"'), 'capture-cy-rcp-10-56.tar.gz');
  assert.equal(dispositionName("attachment; filename*=UTF-8''cap%20one.tgz"), 'cap one.tgz');
  assert.equal(dispositionName(null), null);
  assert.equal(captureFileName('RCP 03', 'capture-cy-rcp-10-56.tar.gz', new Date('2026-12-03T22:09:00Z')), 'RCP 03 capture-cy-rcp-10-56.tar.gz');
  assert.equal(captureFileName('RCP/03', null, new Date('2026-12-03T22:09:00Z')), 'RCP-03 capture 2026-12-03 22-09.tar.gz');
});

test('a capture starts, runs, stops and is saved on this Mac, and a unit on older firmware says it has none', async () => {
  const { mkdtemp, readFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const { SimulatedCaptureUnits } = await import('../src/simulated/capture-unit.js');
  const { CaptureService, CaptureUnavailable } = await import('../src/support-capture/service.js');
  const { revealPath } = await import('../src/open-page-run.js');
  const units = new SimulatedCaptureUnits(address => address === '10.192.1.30');
  await units.start();
  const folder = await mkdtemp(path.join(tmpdir(), 'cyanview-capture-'));
  const service = new CaptureService({ socket: units.socket(), fetch: units.fetch(), folder: () => folder, timeoutMs: 1000, now: () => new Date('2026-12-03T22:09:00Z') });
  try {
    await assert.rejects(service.status('10.192.1.20'), CaptureUnavailable);
    assert.equal((await service.status('10.192.1.30')).status?.phase, 'idle');
    assert.equal((await service.start('10.192.1.30', { filter: { mode: 'all' }, maxMb: 5 }))?.phase, 'running');
    await assert.rejects(service.start('10.192.1.30', { filter: { mode: 'all' } }), /already running/);
    assert.equal((await service.stop('10.192.1.30'))?.phase, 'ready');
    await assert.rejects(service.start('10.192.1.30', { filter: { mode: 'all' } }), /Download or delete the previous capture first/);
    const saved = await service.download('10.192.1.30', 'RCP 03', undefined);
    assert.equal(saved.name, 'RCP 03 capture-10-192-1-30.tar.gz');
    assert.equal(path.dirname(saved.path), folder);
    assert.match(await readFile(saved.path, 'utf8'), /encrypted for Cyanview support/);
    assert.equal((await service.download('10.192.1.30', 'RCP 03', undefined)).name, 'RCP 03 capture-10-192-1-30 2.tar.gz', 'a second download never overwrites the first');
    assert.equal((await service.discard('10.192.1.30'))?.phase, 'idle');
    await assert.rejects(service.download('10.192.1.30', 'RCP 03', undefined), /no capture to download/);
    // Show in Finder takes only a file saved in that folder.
    assert.equal(await revealPath({ path: saved.path }, folder), saved.path);
    await assert.rejects(revealPath({ path: '/etc/hosts' }, folder), /Only a saved capture/);
    await assert.rejects(revealPath({ path: folder + '/../x.tar.gz' }, folder), /Only a saved capture/);
  } finally { await units.close(); await rm(folder, { recursive: true, force: true }); }
});
