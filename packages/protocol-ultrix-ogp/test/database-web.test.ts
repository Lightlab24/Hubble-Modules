import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, expect, it } from 'vitest'
import { UltrixDatabaseClient, UltrixDatabaseError } from '../src/database-web.js'

/*
 * A stand-in for the Ultrix database's web interface, answering the way an Ultrix did on
 * December 3, 2026 (addresses, row shapes, the form content type and the change notice).
 */

const servers: Server[] = []
afterEach(async () => {
  for (const server of servers.splice(0))
    await new Promise((resolve) => server.close(resolve))
})

export async function fakeUltrix(options: { dbMode?: number } = {}) {
  const tables = {
    source: [
      { description: 'HDR 1-1', id: 1, name: 'CAM 1', parentId: 0, tags: '', tally: '', uiId: 0, 'SDI 1': { i: 2, n: 'slot1.in[1]' } },
      { description: 'HDR 1-2', id: 2, name: 'CAM 2', parentId: 0, tags: '', tally: '', uiId: 1 },
    ],
    destination: [
      { description: 'DST 5', id: 5, name: 'LD 22', tags: '', tally: '', tallyMode: 'Normal', uiId: 4 },
      { description: 'DST 6', id: 6, name: 'Adam Dit 1', tags: 'dit', tally: '', tallyMode: 'Routed', uiId: 5, 'AUD 1': { i: 87, n: 'slot1.out[6].audio.ch1' } },
    ],
  }
  const posts: { path: string; contentType: string | undefined; body: unknown }[] = []
  const requests: string[] = []
  const server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      const url = new URL(request.url ?? '/', 'http://router')
      const send = (value: unknown) => {
        response.setHeader('Content-Type', 'application/json')
        response.end(JSON.stringify(value))
      }
      requests.push(`${request.method ?? ''} ${url.pathname}`)
      if (url.pathname === '/logicalEnd/getByIds') {
        const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'))
        const ids = (form.get('ids') ?? '').split(',').map(Number)
        const kind = form.get('logicalEndType') === '1' ? 'source' : 'destination'
        return send({ lastRow: 0, lastId: 0, data: tables[kind].filter((row) => ids.includes(row.id)) })
      }
      if (url.pathname === '/database/active')
        return send({ activeDB: 'SHOW', editDB: 'SHOW', dbMode: options.dbMode ?? 0 })
      const [, kind, action] = url.pathname.split('/') as [string, 'source' | 'destination', string]
      if (action === 'agdata' && kind in tables) return send(tables[kind])
      if (action === 'update' && request.method === 'POST' && kind in tables) {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>[]
        posts.push({ path: url.pathname, contentType: request.headers['content-type'], body })
        for (const row of body) {
          const saved = tables[kind].find((item) => item.id === row.id)
          if (saved) Object.assign(saved, { name: row.name, description: row.description })
        }
        return response.end()
      }
      response.statusCode = 404
      response.end('404 page not found')
    })
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  return { port, posts, requests, tables }
}

it('reads both lists with only the fields a save carries', async () => {
  const router = await fakeUltrix()
  const client = new UltrixDatabaseClient({ host: '127.0.0.1', port: router.port, createWebSocket: null })
  expect(await client.database()).toEqual({ name: 'SHOW', mode: 'auto-save' })
  expect(await client.names('source')).toEqual([
    { id: 1, uiId: 0, name: 'CAM 1', description: 'HDR 1-1', rest: { parentId: 0, tags: '', tally: '' } },
    { id: 2, uiId: 1, name: 'CAM 2', description: 'HDR 1-2', rest: { parentId: 0, tags: '', tally: '' } },
  ])
  expect((await client.names('destination'))[1]).toEqual({
    id: 6,
    uiId: 5,
    name: 'Adam Dit 1',
    description: 'DST 6',
    rest: { tags: 'dit', tally: '', tallyMode: 'Routed' },
  })
})

it('saves a rename as the whole row, the way DashBoard does', async () => {
  const router = await fakeUltrix()
  const client = new UltrixDatabaseClient({ host: '127.0.0.1', port: router.port, createWebSocket: null })
  await client.rename({
    destination: [{ uiId: 5, expectedName: 'Adam Dit 1', description: 'Adam DIT 1 DESC' }],
    source: [{ uiId: 0, expectedName: 'CAM 1', name: 'CAM 1 WIDE' }],
  })
  expect(router.posts).toEqual([
    {
      path: '/source/update',
      contentType: 'application/x-www-form-urlencoded; charset=UTF-8',
      body: [{ description: 'HDR 1-1', id: 1, name: 'CAM 1 WIDE', parentId: 0, tags: '', tally: '', uiId: 0 }],
    },
    {
      path: '/destination/update',
      contentType: 'application/x-www-form-urlencoded; charset=UTF-8',
      // The name is untouched, the tags are kept and the tally mode goes back as its number.
      body: [{ description: 'Adam DIT 1 DESC', id: 6, name: 'Adam Dit 1', tags: 'dit', tally: '', tallyMode: 2, uiId: 5 }],
    },
  ])
  expect((await client.names('source'))[0]?.name).toBe('CAM 1 WIDE')
})

it('sends nothing when any row no longer reads as the operator saw it', async () => {
  const router = await fakeUltrix()
  const client = new UltrixDatabaseClient({ host: '127.0.0.1', port: router.port, createWebSocket: null })
  await expect(
    client.rename({
      source: [{ uiId: 0, expectedName: 'CAM 1', name: 'A' }],
      destination: [{ uiId: 5, expectedName: 'DIT 1', name: 'B' }],
    }),
  ).rejects.toThrow('Destination 6 is now called Adam Dit 1 on the router')
  await expect(
    client.rename({ source: [{ uiId: 40, expectedName: 'X', name: 'Y' }] }),
  ).rejects.toThrow('The router no longer has Source 41')
  await expect(
    client.rename({ source: [{ uiId: 0, expectedName: 'CAM 1', name: 'two\nlines' }] }),
  ).rejects.toThrow(UltrixDatabaseError)
  expect(router.posts).toEqual([])
})

it('refuses to rename while the database is protected or mid-edit', async () => {
  for (const [dbMode, words] of [
    [1, 'protected'],
    [2, 'not Auto Save'],
  ] as const) {
    const router = await fakeUltrix({ dbMode })
    const client = new UltrixDatabaseClient({ host: '127.0.0.1', port: router.port, createWebSocket: null })
    await expect(
      client.rename({ source: [{ uiId: 0, expectedName: 'CAM 1', name: 'A' }] }),
    ).rejects.toThrow(words)
    expect(router.posts).toEqual([])
  }
})

it('says so in plain words when the web port does not answer', async () => {
  const router = await fakeUltrix()
  const port = router.port
  await new Promise((resolve) => servers.pop()!.close(resolve))
  const client = new UltrixDatabaseClient({ host: '127.0.0.1', port, createWebSocket: null })
  await expect(client.names('source')).rejects.toThrow(
    "The router's database page (port 8080) could not be reached",
  )
})

it('passes on change notices and opens the channel again after it drops', async () => {
  const sockets: { url: string; onmessage: ((event: { data: unknown }) => void) | null; onclose: (() => void) | null; onerror: (() => void) | null; closed: boolean; close(): void }[] = []
  const client = new UltrixDatabaseClient({
    host: '10.0.0.9',
    reconnectDelayMs: 5,
    createWebSocket: (url) => {
      const socket = { url, onmessage: null, onclose: null, onerror: null, closed: false, close() { this.closed = true } }
      sockets.push(socket)
      return socket
    },
  })
  const seen: unknown[] = []
  const stop = client.subscribe((change) => seen.push(change))
  expect(sockets.map((socket) => socket.url)).toEqual(['ws://10.0.0.9:8080/dsws'])
  sockets[0]!.onmessage!({
    data: '{"timestamp":"2026-12-03 17:54:43","dbName":"RIVIAN_26","table":"destinations","rowIds":[6],"operation":2}',
  })
  sockets[0]!.onmessage!({ data: 'not json' })
  expect(seen).toEqual([{ table: 'destinations', rowIds: [6], operation: 'update' }])
  sockets[0]!.onclose!()
  await new Promise((resolve) => setTimeout(resolve, 30))
  expect(sockets).toHaveLength(2)
  stop()
  expect(sockets[1]!.closed).toBe(true)
  sockets[1]!.onclose!()
  await new Promise((resolve) => setTimeout(resolve, 30))
  expect(sockets).toHaveLength(2)
})

it('reads a few rows by identity without the whole list', async () => {
  const router = await fakeUltrix()
  const client = new UltrixDatabaseClient({ host: '127.0.0.1', port: router.port, createWebSocket: null })
  expect((await client.rowsByIds('destination', [6])).map((row) => [row.uiId, row.name])).toEqual([
    [5, 'Adam Dit 1'],
  ])
  expect(await client.rowsByIds('source', [])).toEqual([])
  expect(router.requests).toEqual(['POST /logicalEnd/getByIds'])
})
