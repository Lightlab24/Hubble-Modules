import { readFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { fileURLToPath } from 'node:url'

/**
 * A stand-in for CyanView Studio's control API, for tests and for trying the module in Hubble
 * with no Studio and no cameras. It keeps a small project in memory and answers the routes the
 * module uses the way Studio's API description says it does.
 *
 * Run it by itself with `npx tsx modules/cyanview-studio/test/fake-studio.ts 4181`.
 */
export interface FakeStudioNode {
  id: string
  number: number
  name: string
  enabled: boolean
  selected: boolean
  locked: boolean
}

export interface FakeStudio {
  readonly port: number
  /** Every request that changes something, in order. */
  readonly commands: { method: string; path: string; body: unknown }[]
  /** Every request, in order, as `METHOD /path`. */
  readonly requests: string[]
  studioOpen: boolean
  /** The number of the feed open in Studio, or null for none. */
  selectedFeed: number | null
  panelsLocked: boolean
  fade: { enabled: boolean; duration_ms: number; steps: number }
  readonly feeds: {
    id: number
    number: number
    name: string
    camera_id: string | null
    power_grade: string | null
    fx_preset: string | null
    nodes: FakeStudioNode[]
  }[]
  close(): Promise<void>
}

const POWER_GRADES = [
  { id: 70, name: 'SLOG3' },
  { id: 71, name: 'Rec709' },
]
const FX_PRESETS = [
  { number: 1, name: 'Soft' },
  { number: 2, name: 'Punch' },
]

function nodes(): FakeStudioNode[] {
  return [
    { id: '1', number: 1, name: 'SLOG 3', enabled: true, selected: true, locked: false },
    { id: '9', number: 2, name: 'Grade', enabled: true, selected: false, locked: false },
    { id: '2', number: 3, name: 'ODT', enabled: false, selected: false, locked: false },
  ]
}

export async function startFakeStudio(
  port = 0,
  /** Told each request as it arrives, as `METHOD /path body`. */
  heard: (line: string) => void = () => undefined,
): Promise<FakeStudio> {
  const openapi = readFileSync(
    new URL('./fixtures/cyanview-studio-openapi.json', import.meta.url),
    'utf8',
  )
  const studio: Omit<FakeStudio, 'port' | 'close'> = {
    commands: [],
    requests: [],
    studioOpen: true,
    selectedFeed: 1,
    panelsLocked: false,
    fade: { enabled: true, duration_ms: 1000, steps: 29 },
    feeds: [
      { id: 152, number: 1, name: 'Feed 1', camera_id: 'cam1' },
      { id: 153, number: 2, name: 'Feed 2', camera_id: null },
    ].map((feed) => ({ ...feed, power_grade: null, fx_preset: null, nodes: nodes() })),
  }
  const feedFor = (reference: string) =>
    /^[0-9]+$/u.test(reference)
      ? studio.feeds.find((feed) => feed.number === Number(reference))
      : reference.startsWith('id:')
        ? studio.feeds.find((feed) => String(feed.id) === reference.slice(3))
        : reference.startsWith('camera:')
          ? studio.feeds.find((feed) => feed.camera_id === reference.slice(7))
          : undefined
  const nodeFor = (list: FakeStudioNode[], reference: string) =>
    /^[0-9]+$/u.test(reference)
      ? list.find((node) => node.number === Number(reference))
      : reference.startsWith('id:')
        ? list.find((node) => node.id === reference.slice(3))
        : list.find((node) => node.name.toLowerCase() === reference.toLowerCase())

  const server: Server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? '/', 'http://studio.invalid')
      const method = request.method ?? 'GET'
      const path = url.pathname
      studio.requests.push(`${method} ${path}`)
      const send = (status: number, value: unknown) => {
        response.writeHead(status, { 'content-type': 'application/json' })
        response.end(JSON.stringify(value))
      }
      const refuse = (status: number, code: string, message: string) => {
        send(status, { error: { code, message } })
      }
      if (method === 'GET' && path === '/api/openapi') {
        heard('GET /api/openapi')
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(openapi)
        return
      }
      let body: unknown
      if (method !== 'GET') {
        const text = await read(request)
        try {
          body = text === '' ? undefined : (JSON.parse(text) as unknown)
        } catch {
          refuse(400, 'bad_request', 'Malformed JSON')
          return
        }
        studio.commands.push({ method, path, body })
      }
      heard(`${method} ${path}${body === undefined ? '' : ` ${JSON.stringify(body)}`}`)
      const input = (typeof body === 'object' && body !== null ? body : {}) as Record<
        string,
        unknown
      >

      // Not Studio's: renames a node, as an operator would in Studio, for trying the lists.
      const rename = /^\/fake\/feeds\/([0-9]+)\/nodes\/([0-9]+)$/u.exec(path)
      if (rename && method === 'PUT') {
        const node = studio.feeds
          .find((feed) => feed.number === Number(rename[1]))
          ?.nodes.find((item) => item.number === Number(rename[2]))
        if (!node || typeof input.name !== 'string') {
          refuse(404, 'not_found', 'No such node')
          return
        }
        node.name = input.name
        send(200, node)
        return
      }
      if (path === '/api/control/feed' && method === 'POST') {
        const number = url.searchParams.get('feed_number')
        const camera = url.searchParams.get('camera_id')
        const opened = studio.feeds.find((feed) =>
          number !== null ? feed.number === Number(number) : feed.camera_id === camera,
        )
        if (!opened) {
          refuse(404, 'not_found', 'No such feed')
          return
        }
        studio.selectedFeed = opened.number
        send(200, { status: 'ok' })
      } else if (path === '/api/v1/selected-feed' && method === 'PUT') {
        const reference = String(input.feed)
        if (!/^(?:[1-9][0-9]*|id:[1-9][0-9]*|camera:.+)$/u.test(reference)) {
          refuse(
            422,
            'validation_error',
            'feed must be a number (1), an id (id:42) or a camera (camera:cam1)',
          )
        } else if (!studio.studioOpen) {
          refuse(409, 'studio_closed', 'No studio window is open')
        } else {
          // Studio passes the feed to its window without checking that the project has it.
          studio.selectedFeed = feedFor(reference)?.number ?? studio.selectedFeed
          send(202, { status: 'accepted' })
        }
      } else if (path === '/api/v1/state' && method === 'GET') {
        send(200, {
          studio_open: studio.studioOpen,
          panels_locked: studio.panelsLocked,
          selected_feed: studio.selectedFeed,
          feeds: studio.feeds.map(({ nodes: _nodes, fx_preset: _preset, ...feed }) => feed),
          power_grades: POWER_GRADES,
          fx_presets: FX_PRESETS,
          macros: [],
          preview_presets: [],
        })
      } else if (path === '/api/v1/fade' && method === 'GET') {
        send(200, studio.fade)
      } else if (path === '/api/v1/fade' && method === 'PUT') {
        const allowed = ['enabled', 'duration_ms', 'steps']
        const keys = Object.keys(input)
        if (
          keys.length === 0 ||
          keys.some((key) => !allowed.includes(key)) ||
          ('enabled' in input && typeof input.enabled !== 'boolean') ||
          ('duration_ms' in input && !whole(input.duration_ms, 0, 60_000)) ||
          ('steps' in input && !whole(input.steps, 0, 199))
        ) {
          refuse(422, 'invalid_request', 'Invalid fade')
          return
        }
        studio.fade = { ...studio.fade, ...(input as Partial<FakeStudio['fade']>) }
        send(200, studio.fade)
      } else if (path === '/api/v1/panel-lock' && method === 'GET') {
        send(200, { locked: studio.panelsLocked })
      } else if (path === '/api/v1/panel-lock' && method === 'PUT') {
        if (typeof input.locked !== 'boolean') {
          refuse(422, 'invalid_request', 'locked must be true or false')
          return
        }
        studio.panelsLocked = input.locked
        send(200, { locked: studio.panelsLocked })
      } else if (path === '/api/v1/panel-lock/toggle' && method === 'POST') {
        studio.panelsLocked = !studio.panelsLocked
        send(200, { locked: studio.panelsLocked })
      } else {
        const match = /^\/api\/v1\/feeds\/([^/]+)\/(.+)$/u.exec(path)
        const feed = match ? feedFor(decodeURIComponent(match[1]!)) : undefined
        const rest = match?.[2] ?? ''
        if (!match) {
          refuse(404, 'not_found', 'No such route')
        } else if (!feed) {
          refuse(404, 'not_found', `No feed ${decodeURIComponent(match[1]!)} in this project`)
        } else if (rest === 'nodes' && method === 'GET') {
          send(200, { nodes: feed.nodes })
        } else if (method !== 'PUT') {
          refuse(404, 'not_found', 'No such route')
        } else if (!studio.studioOpen) {
          refuse(409, 'studio_closed', 'No studio window is open')
        } else if (rest === 'power-grade') {
          const grade = POWER_GRADES.find(
            (item) =>
              item.name.toLowerCase() === String(input.power_grade).toLowerCase() ||
              String(item.id) === String(input.power_grade),
          )
          if (!grade) {
            refuse(422, 'invalid_request', `No Power Grade ${String(input.power_grade)}`)
            return
          }
          feed.power_grade = grade.name
          // A Power Grade replaces the nodes and their ids.
          feed.nodes = nodes().map((node) => ({ ...node, id: `${node.id}${String(grade.id)}` }))
          send(202, { status: 'accepted' })
        } else if (rest === 'fx-preset') {
          const preset = FX_PRESETS.find(
            (item) =>
              item.name.toLowerCase() === String(input.preset).toLowerCase() ||
              String(item.number) === String(input.preset),
          )
          if (!preset) {
            refuse(422, 'invalid_request', `No FX preset ${String(input.preset)}`)
            return
          }
          feed.fx_preset = preset.name
          send(202, { status: 'accepted' })
        } else if (rest === 'selected-node') {
          const node = nodeFor(feed.nodes, String(input.node))
          if (!node) {
            refuse(422, 'invalid_request', `No node ${String(input.node)}`)
            return
          }
          for (const item of feed.nodes) item.selected = item === node
          send(202, { status: 'accepted' })
        } else if (rest.startsWith('nodes/')) {
          const reference = decodeURIComponent(rest.slice(6))
          const node = nodeFor(feed.nodes, reference)
          if (!node || typeof input.enabled !== 'boolean') {
            refuse(422, 'invalid_request', `No node ${reference}`)
            return
          }
          node.enabled = input.enabled
          send(202, { status: 'accepted' })
        } else {
          refuse(404, 'not_found', 'No such route')
        }
      }
    })()
  })
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve))
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('Fake Studio has no port')
  return Object.assign(studio, {
    port: address.port,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => {
          resolve()
        })
      }),
  })
}

function whole(value: unknown, min: number, max: number): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

async function read(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const studio = await startFakeStudio(Number(process.argv[2] ?? 4181), (line) => {
    console.log(line)
  })
  console.log(`Fake CyanView Studio on http://127.0.0.1:${String(studio.port)}`)
}
