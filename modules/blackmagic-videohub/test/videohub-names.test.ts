import { FakeVideohubServer, VideohubClient } from '@hubble/protocol-videohub'
import { singleLevelNamesService } from '@hubble/router-runtime/single-level-names'
import { afterEach, expect, it } from 'vitest'
import { VideohubNames } from '../src/videohub-names.js'

/*
 * Renaming on a Videohub through its protocol, against the protocol's fake server: the INPUT LABELS
 * and OUTPUT LABELS blocks, ACK or NAK, and the labels the router sends every client after. No
 * Videohub has seen this yet.
 */

const cleanups: (() => unknown)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

async function connected() {
  const server = await FakeVideohubServer.start({ sourceCount: 4, destinationCount: 4 })
  cleanups.push(() => server.close())
  const client = new VideohubClient({
    host: '127.0.0.1',
    port: server.port,
    requestTimeoutMs: 500,
    connectTimeoutMs: 1000,
  })
  await client.connect()
  cleanups.push(() => client.disconnect())
  const names = new VideohubNames(client)
  const service = singleLevelNamesService(names, {
    layout: 'name',
    maxLength: 128,
    product: 'Videohub',
  })
  return { server, client, names, service }
}

it('writes an input and an output label, and every Hubble list has them at once', async () => {
  const { server, client, service } = await connected()
  const before = await service.read()
  expect(before.layout).toBe('name')
  const input = before.sources[1]!
  const output = before.destinations[2]!
  await service.rename([
    { kind: 'source', address: 2, expectedName: input.name, name: 'CAM 2' },
    { kind: 'destination', address: 3, expectedName: output.name, name: 'REC B' },
  ])
  expect(server.labelCommands).toEqual([
    { address: 2, name: 'CAM 2', kind: 'input' },
    { address: 3, name: 'REC B', kind: 'output' },
  ])
  // The client's own catalog, which keys and lists read, has the router's new labels.
  expect(client.snapshot().sources[1]?.name).toBe('CAM 2')
  expect(client.snapshot().destinations[2]?.name).toBe('REC B')
  const after = await service.read()
  expect(after.sources[1]?.name).toBe('CAM 2')
})

it('says the Videohub refused a label, and changes nothing', async () => {
  const { server, client, service } = await connected()
  const input = (await service.read()).sources[0]!
  server.refuseLabels = true
  await expect(
    service.rename([{ kind: 'source', address: 1, expectedName: input.name, name: 'CAM 1' }]),
  ).rejects.toThrow('The Videohub refused the label for Input 1')
  expect(client.snapshot().sources[0]?.name).toBe(input.name)
})

it('refuses a stale screen before anything is written', async () => {
  const { server, service } = await connected()
  await expect(
    service.rename([{ kind: 'source', address: 1, expectedName: 'Not this', name: 'CAM 1' }]),
  ).rejects.toThrow('Source 1 has moved on the router; refresh router names')
  expect(server.labelCommands).toEqual([])
  await expect(
    service.rename([
      { kind: 'source', address: 1, expectedName: (await service.read()).sources[0]!.name, name: 'x'.repeat(129) },
    ]),
  ).rejects.toThrow('the Videohub takes 128 characters at most')
  expect(server.labelCommands).toEqual([])
})
