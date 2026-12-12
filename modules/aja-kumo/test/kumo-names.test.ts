import { afterEach, beforeEach, expect, it } from 'vitest'
import { singleLevelNamesService } from '@hubble/router-runtime/single-level-names'
import { AjaKumoClient } from '../src/aja-kumo-client.js'
import { AjaKumoConnectionDefinitionSchema } from '../src/config.js'
import { FakeAjaKumo } from './fixtures/fake-aja-kumo.mjs'

/*
 * Line 1 and Line 2 of each name, written to a KUMO over its HTTP interface the way its own web
 * page sets a parameter, against a fake KUMO. No KUMO has seen this yet.
 */

let server: FakeAjaKumo
const clients: AjaKumoClient[] = []
beforeEach(async () => {
  server = new FakeAjaKumo()
  await server.start()
})
afterEach(async () => {
  for (const client of clients.splice(0)) client.disconnect()
  await server.stop()
})

async function connected() {
  const client = new AjaKumoClient(
    AjaKumoConnectionDefinitionSchema.parse({
      connectionId: '00000000-0000-4000-8000-000000000001',
      type: 'aja-kumo',
      name: 'KUMO',
      enabled: true,
      host: '127.0.0.1',
      port: server.port,
      requestTimeoutMs: 500,
      reconnectDelayMs: 100,
      schemaVersion: 1,
    }),
  )
  clients.push(client)
  await client.connect()
  const service = singleLevelNamesService(client, {
    layout: 'two-lines',
    maxLength: 8,
    product: 'AJA KUMO',
  })
  return { client, service }
}

it('reads both lines, writes the changed ones, and keys and lists have the joined name', async () => {
  const { client, service } = await connected()
  const before = await service.read()
  expect(before.sources[1]).toEqual({
    address: 2,
    name: 'Source 2 Studio',
    description: '',
    line1: 'Source 2',
    line2: 'Studio',
  })
  await service.rename([
    { kind: 'source', address: 2, expectedName: 'Source 2 Studio', line1: 'CAM 2', line2: 'A7S III' },
    { kind: 'destination', address: 1, expectedName: 'Destination 1 Studio', line2: '' },
  ])
  expect(server.nameWrites).toEqual([
    { paramid: 'eParamID_XPT_Source2_Line_1', value: 'CAM 2' },
    { paramid: 'eParamID_XPT_Source2_Line_2', value: 'A7S III' },
    { paramid: 'eParamID_XPT_Destination1_Line_2', value: '' },
  ])
  // The catalog keys and lists read has the joined names at once.
  expect(client.snapshot().sources[1]?.name).toBe('CAM 2 A7S III')
  expect(client.snapshot().destinations[0]?.name).toBe('Destination 1')
  expect((await service.read()).sources[1]).toMatchObject({ line1: 'CAM 2', line2: 'A7S III' })
})

it('says which line the KUMO refused, and what it kept when it kept something else', async () => {
  const { client, service } = await connected()
  server.refuseNames = true
  await expect(
    service.rename([{ kind: 'source', address: 1, expectedName: 'Source 1 Studio', line2: 'JIB' }]),
  ).rejects.toThrow('The KUMO refused Line 2 of Source 1: HTTP 406')
  expect(client.snapshot().sources[0]?.name).toBe('Source 1 Studio')

  server.refuseNames = false
  server.keepNameAs = 'JIB ARM'
  await expect(
    service.rename([{ kind: 'source', address: 1, expectedName: 'Source 1 Studio', line2: 'JIB' }]),
  ).rejects.toThrow('The KUMO kept Line 2 of Source 1 as "JIB ARM"')
  // What the KUMO has is what Hubble shows.
  expect(client.snapshot().sources[0]?.name).toBe('Source 1 JIB ARM')
})
