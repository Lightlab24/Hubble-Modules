import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// The Firmware tab with an RCP file, against the preview's stand-ins for each device's update page (test/fake-update-page.ts).
// The page's own parts go through the preview's bridge, which carries them as Hubble does, one JSON message each.
const ui = (page: Page) => page.frameLocator('iframe');

function cpioEntry(name: string, body: Buffer): Buffer {
  const nameBytes = Buffer.from(name + '\0');
  const fields = [0, 0o100644, 0, 0, 1, 0, body.length, 0, 0, 0, 0, nameBytes.length, 0];
  const header = Buffer.from('070701' + fields.map(value => value.toString(16).padStart(8, '0')).join(''), 'latin1');
  const pad = (length: number) => Buffer.alloc((4 - (length % 4)) % 4);
  const withName = Buffer.concat([header, nameBytes]);
  return Buffer.concat([withName, pad(withName.length), body, pad(body.length)]);
}

test('an RCP file lists the devices as soon as it is chosen, sends in parts several at a time, and installs on the RCP', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  // The real RCP package's sw-description, and enough after it for seven parts of 180,000 bytes.
  const description = await readFile(path.resolve('test/fixtures/firmware/sw-description-rcp.txt'));
  const bytes = Buffer.concat([
    cpioEntry('sw-description', description), cpioEntry('sw-description.sig', Buffer.alloc(384, 1)),
    cpioEntry('cyanos-cy-rcp.rootfs.ext4.gz', Buffer.from(Array.from({ length: 1_200_000 }, (_, i) => (i * 13 + 1) & 0xff))),
    cpioEntry('TRAILER!!!', Buffer.alloc(0)),
  ]);
  const dir = await mkdtemp(path.join(tmpdir(), 'cyanview-firmware-spec-'));
  const file = path.join(dir, 'cy-rcp-cyanos-26.11.1rc4.swu');
  await writeFile(file, bytes);

  await request.post('/__reset', { data: { sample: false, remi: true } });
  await request.post('/__firmware', { data: { holdParts: true, pages: [
    { address: '10.192.1.10', hardware: 'cy-rio-rev2', version: '26.10.1' },
    { address: '10.192.1.20', hardware: 'cy-rcp', version: '26.11.1rc1', installs: '26.11.1rc4', stepMs: 150 },
    { address: '10.192.1.30', hardware: 'cy-rcp', version: '26.11.1rc4' },
  ] } });
  // Every message the page sends, as Hubble would measure it, and how many parts are in flight at once.
  let inFlight = 0, mostInFlight = 0, longestMessage = 0, longestValue = 0, parts = 0;
  await page.route('**/__rpc', async route => {
    const body = route.request().postData() ?? '';
    const message = JSON.parse(body) as { commandId?: string; value?: unknown };
    longestMessage = Math.max(longestMessage, body.length);
    longestValue = Math.max(longestValue, JSON.stringify(message.value ?? null).length);
    const isPart = message.commandId === 'firmware-part';
    if (isPart) { parts++; inFlight++; mostInFlight = Math.max(mostInFlight, inFlight); }
    try { await route.fulfill({ response: await route.fetch() }); } finally { if (isPart) inFlight--; }
  });
  await page.goto('/'); const f = ui(page);
  await f.locator('[data-tab="firmware"]').click();
  const panel = f.locator('#hc-firmware');
  await expect(panel.locator('[data-role="fw-rows"]')).toContainText('Choose a RIO, RCP or Gateway firmware file (.swu)');
  const row = (name: string) => panel.locator('tr', { has: page.locator(`xpath=./td[2][normalize-space()="${name}"]`) });
  const install = panel.locator('[data-action="fw-install"]');

  await panel.locator('[data-role="fw-input"]').setInputFiles(file);
  // Every device is listed, and each RCP's own page read, while the parts after the first are still held.
  await expect(row('Master RCP').locator('td').nth(5)).toHaveText('Ready');
  await expect(row('Master RCP').locator('td').nth(4)).toHaveText('26.11.1rc1 · rootfs2');
  await expect(row('Downstream RCP').locator('td').nth(5)).toHaveText('Already on this version');
  await expect(row('Stage RIO').locator('td').nth(5)).toHaveText('RCP file. Stage RIO is a RIO.');
  await expect(row('Master RCP').locator('input[type="checkbox"]')).toBeChecked();
  await expect(row('Master RCP').locator('input[type="checkbox"]')).toBeEnabled();
  await expect(row('Downstream RCP').locator('input[type="checkbox"]')).not.toBeChecked();
  await expect(row('Stage RIO').locator('input[type="checkbox"]')).toBeDisabled();
  await expect(panel.locator('[data-role="fw-summary"]')).toHaveText(/^Sending file, \d+%$/);
  await expect(install).toBeDisabled();
  await expect.poll(() => inFlight).toBe(6);
  // A tick changed while the file is still going is kept when the whole file has arrived.
  await row('Downstream RCP').locator('input[type="checkbox"]').check();
  await row('Downstream RCP').locator('input[type="checkbox"]').uncheck();

  await request.post('/__firmware', { data: { releaseParts: true } });
  await expect(panel.locator('[data-role="fw-summary"]')).toHaveText('Choose the RCPs to update');
  await expect(panel.locator('[data-role="fw-file-name"]')).toHaveText('cy-rcp-cyanos-26.11.1rc4.swu · 26.11.1rc4 · cy-rcp');
  await expect(install).toBeEnabled();
  await expect(row('Downstream RCP').locator('input[type="checkbox"]')).not.toBeChecked();
  expect(parts).toBe(Math.ceil(bytes.length / 180000) - 1);
  expect(mostInFlight).toBe(6);
  // Inside Hubble's limits on a page message (264,192 characters) and the value it carries (262,144).
  expect(longestMessage).toBeLessThanOrEqual(264192);
  expect(longestValue).toBeLessThanOrEqual(262144);
  expect(longestValue).toBeGreaterThan(240000);

  // Hubble's question names the one RCP that restarts; Cancel sends nothing.
  await install.click();
  const question = f.getByRole('alertdialog').or(f.getByRole('dialog', { name: /Install this firmware/ }));
  await expect(question).toContainText('Install this firmware on Master RCP?');
  await expect(question).toContainText('Master RCP restarts to install it, so only go ahead if it isn’t on air.');
  await question.getByRole('button', { name: 'Cancel' }).click();
  let pages = (await (await request.post('/__firmware', { data: {} })).json()).pages as { address: string; uploads: { bytes: number; sha256: string; fileName: string }[]; requests: number }[];
  expect(pages.find(item => item.address === '10.192.1.20')!.uploads).toEqual([]);
  await install.click();
  await f.getByRole('button', { name: 'Install', exact: true }).last().click();
  await expect(row('Master RCP').locator('td').nth(6)).toHaveText('Installed 26.11.1rc4, back online', { timeout: 15000 });
  await expect(panel.locator('[data-role="fw-summary"]')).toHaveText('Updates finished');

  pages = (await (await request.post('/__firmware', { data: {} })).json()).pages;
  const byAddress = Object.fromEntries(pages.map(item => [item.address, item]));
  expect(byAddress['10.192.1.20']!.uploads).toEqual([{ bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), contentLength: expect.any(Number), fileName: 'cy-rcp-cyanos-26.11.1rc4.swu' }]);
  expect(byAddress['10.192.1.30']!.uploads).toEqual([]);
  // The RIO is ruled out by kind, so nothing at all reached it.
  expect(byAddress['10.192.1.10']!.requests).toBe(0);
  expect(errors).toEqual([]);
  await rm(dir, { recursive: true, force: true });
});

// Dec 4, 2026: Gateway 1 (CY-GATEWAY-10-54) serves the same System Update page as an RCP, as `HW: cy-gateway-pc-x86-64`.
// It is the Master RCP of a REMI setup, so the question says its cameras, and the REMI cameras through it, drop while it restarts.
test('a Gateway file goes only to the Gateway, and the question says its REMI cameras drop until it is back', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const description = await readFile(path.resolve('test/fixtures/firmware/sw-description-gateway.txt'));
  const versionPage = await readFile(path.resolve('test/fixtures/firmware/version-gateway.html'), 'utf8');
  const bytes = Buffer.concat([
    cpioEntry('sw-description', description), cpioEntry('sw-description.sig', Buffer.alloc(384, 1)), cpioEntry('post-script.sh', Buffer.from('#!/usr/bin/env bash\n')),
    cpioEntry('cyanos-cy-gateway-pc-x86-64.rootfs.ext4.gz', Buffer.from(Array.from({ length: 600_000 }, (_, i) => (i * 11 + 2) & 0xff))),
    cpioEntry('TRAILER!!!', Buffer.alloc(0)),
  ]);
  const dir = await mkdtemp(path.join(tmpdir(), 'cyanview-firmware-spec-'));
  const file = path.join(dir, 'cy-gateway-pc-x86-64-cyanos-26.11.1rc4.swu');
  await writeFile(file, bytes);
  // The software-only package, whose own script installs it on RCPs and RIOs.
  const software = path.join(dir, 'cy-gateway-all_26.7.1rc1-07525d43-r0_armhf.swu');
  await writeFile(software, Buffer.concat([cpioEntry('sw-description', await readFile(path.resolve('test/fixtures/firmware/sw-description-gateway-all.txt'))), cpioEntry('TRAILER!!!', Buffer.alloc(0))]));

  // The Gateway is the first controller, then two RCPs that reach their cameras through it.
  await request.post('/__reset', { data: { sample: false, remi: true, gateway: true } });
  const rpc = async (commandId: string, value: unknown = null) => (await (await request.post('/__rpc', { data: { commandId, value } })).json()).result;
  const { revision, plan } = await rpc('read-plan');
  plan.devices.find((device: { id: string }) => device.id === 'CY-GWY-1-10').name = 'Gateway 1';
  expect((await rpc('save-plan', { revision, plan })).revision).toBeTruthy();
  await request.post('/__firmware', { data: { pages: [
    { address: '10.192.1.10', hardware: 'cy-gateway-pc-x86-64', version: '26.7.1rc2', installs: '26.11.1rc4', page: versionPage, stepMs: 1200, restartMs: 2500 },
    { address: '10.192.1.20', hardware: 'cy-rcp', version: '26.11.1rc1' },
    { address: '10.192.1.30', hardware: 'cy-rcp', version: '26.11.1rc1' },
  ] } });
  await page.goto('/'); const f = ui(page);
  await f.locator('[data-tab="firmware"]').click();
  const panel = f.locator('#hc-firmware');
  const row = (name: string) => panel.locator('tr', { has: page.locator(`xpath=./td[2][normalize-space()="${name}"]`) });
  const install = panel.locator('[data-action="fw-install"]');

  // The software-only package goes nowhere, and says why on every row.
  await panel.locator('[data-role="fw-input"]').setInputFiles(software);
  await expect(panel.locator('[data-role="fw-summary"]')).toHaveText('This file can’t be sent');
  await expect(panel.locator('[data-role="fw-messages"]')).toContainText('This file updates the cy-gateway-all software, not CyanOS');
  await expect(row('Gateway 1').locator('input[type="checkbox"]')).toBeDisabled();
  await expect(row('Master RCP').locator('input[type="checkbox"]')).toBeDisabled();
  await expect(install).toBeDisabled();

  await panel.locator('[data-role="fw-input"]').setInputFiles(file);
  await expect(panel.locator('[data-role="fw-summary"]')).toHaveText('Choose the Gateways to update');
  await expect(panel.locator('[data-role="fw-file-name"]')).toHaveText('cy-gateway-pc-x86-64-cyanos-26.11.1rc4.swu · 26.11.1rc4 · cy-gateway-pc-x86-64');
  await expect(row('Gateway 1').locator('td').nth(2)).toHaveText('Gateway');
  await expect(row('Gateway 1').locator('td').nth(4)).toHaveText('26.7.1rc2 · rootfs1');
  await expect(row('Gateway 1').locator('td').nth(5)).toHaveText('Ready');
  await expect(row('Gateway 1').locator('input[type="checkbox"]')).toBeChecked();
  await expect(row('Master RCP').locator('td').nth(5)).toHaveText('Gateway file. Master RCP is an RCP.');
  await expect(row('Master RCP').locator('input[type="checkbox"]')).toBeDisabled();
  await expect(install).toBeEnabled();

  // Hubble's question names the Gateway and the cameras that drop; Cancel sends nothing.
  await install.click();
  const question = f.getByRole('alertdialog').or(f.getByRole('dialog', { name: /Install this firmware/ }));
  await expect(question).toContainText('Install this firmware on Gateway 1?');
  await expect(question).toContainText('Gateway 1 restarts to install it. Its cameras, and the REMI cameras that reach RCPs through it, drop until it is back, so only go ahead if none of them is on air.');
  await question.getByRole('button', { name: 'Cancel' }).click();
  let pages = (await (await request.post('/__firmware', { data: {} })).json()).pages as { address: string; uploads: { bytes: number; sha256: string; fileName: string }[]; requests: number }[];
  expect(pages.find(item => item.address === '10.192.1.10')!.uploads).toEqual([]);

  await install.click();
  await f.getByRole('button', { name: 'Install', exact: true }).last().click();
  // Its install progress, as its own page reports it, then the restart while its page is gone.
  await expect(row('Gateway 1').locator('td').nth(5)).toHaveText('Installing', { timeout: 10000 });
  await expect(row('Gateway 1').getByRole('progressbar', { name: 'Install progress for Gateway 1' })).toHaveAttribute('aria-valuenow', /^(10|50)$/, { timeout: 10000 });
  await expect(row('Gateway 1').locator('td').nth(5)).toHaveText('Restarting', { timeout: 10000 });
  await expect(row('Gateway 1').locator('td').nth(4)).toHaveText('26.7.1rc2 · rootfs1');
  await expect(row('Gateway 1').locator('td').nth(6)).toHaveText('Installed 26.11.1rc4, back online', { timeout: 15000 });
  // Back on the new version, on its other rootfs, as its own page now says.
  await expect(row('Gateway 1').locator('td').nth(4)).toHaveText('26.11.1rc4 · rootfs2');
  await expect(row('Gateway 1').locator('input[type="checkbox"]')).toBeDisabled();
  await expect(panel.locator('[data-role="fw-summary"]')).toHaveText('Updates finished');

  pages = (await (await request.post('/__firmware', { data: {} })).json()).pages;
  const byAddress = Object.fromEntries(pages.map(item => [item.address, item]));
  expect(byAddress['10.192.1.10']!.uploads).toEqual([{ bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), contentLength: expect.any(Number), fileName: 'cy-gateway-pc-x86-64-cyanos-26.11.1rc4.swu' }]);
  // The RCPs are ruled out by kind, so nothing at all reached them.
  expect(byAddress['10.192.1.20']!.requests).toBe(0);
  expect(byAddress['10.192.1.30']!.requests).toBe(0);
  expect(errors).toEqual([]);
  await rm(dir, { recursive: true, force: true });
});
