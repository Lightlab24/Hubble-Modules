import { z } from 'zod'

import type { CyanViewStudioConnectionDefinition } from './config.js'

export const CYANVIEW_STUDIO_RESPONSE_MAX_BYTES = 1_048_576

const SelectFeedResponseSchema = z.strictObject({ status: z.literal('ok') }).readonly()
const API_VERSION_MAX_CODE_POINTS = 128

export type CyanViewStudioHttpClientErrorCode =
  | 'unavailable'
  | 'timeout'
  | 'camera_not_found'
  | 'feed_not_found'
  | 'invalid_request'
  | 'protocol_error'
  | 'studio_closed'
  | 'not_found'
  | 'not_saved'

export class CyanViewStudioHttpClientError extends Error {
  override readonly name = 'CyanViewStudioHttpClientError'

  constructor(
    readonly code: CyanViewStudioHttpClientErrorCode,
    message: string,
    /** What Studio said was wrong, as one short line. Null when it gave no reason. */
    readonly detail: string | null = null,
  ) {
    super(message)
  }
}

/** The Studio commands, each with the operation that carries it. */
export const CYANVIEW_STUDIO_COMMAND_OPERATIONS = {
  'select-feed': ['/api/v1/selected-feed', 'put'],
  'lut-fade': ['/api/v1/fade', 'put'],
  'power-grade': ['/api/v1/feeds/{feed}/power-grade', 'put'],
  'node-state': ['/api/v1/feeds/{feed}/nodes/{node}', 'put'],
  'select-node': ['/api/v1/feeds/{feed}/selected-node', 'put'],
  'fx-preset': ['/api/v1/feeds/{feed}/fx-preset', 'put'],
  'panel-lock': ['/api/v1/panel-lock', 'put'],
} as const

export type CyanViewStudioCommand = keyof typeof CYANVIEW_STUDIO_COMMAND_OPERATIONS

export interface CyanViewStudioProbeResult {
  readonly apiVersion: string
  readonly supportsFeedId: boolean
  readonly supportsFeedNumber: boolean
  /** The commands this Studio's API description lists. An older Studio lists none. */
  readonly commands: readonly CyanViewStudioCommand[]
}

export interface CyanViewStudioFeed {
  readonly id: number
  readonly number: number
  readonly name: string
  readonly cameraId: string | null
  /** The name of the Power Grade last applied to the feed, when Studio says. */
  readonly powerGrade?: string | null
}

export interface CyanViewStudioCatalog {
  readonly studioOpen: boolean
  /** The number in the list of the feed open in Studio, or null when none is. */
  readonly selectedFeed: number | null
  /** Whether Studio's Tangent and MIDI panels are locked, when Studio says. */
  readonly panelsLocked?: boolean | null
  readonly feeds: readonly CyanViewStudioFeed[]
  readonly powerGrades: readonly Readonly<{ id: number; name: string }>[]
  readonly fxPresets: readonly Readonly<{ number: number; name: string }>[]
}

export interface CyanViewStudioNode {
  readonly id: string
  readonly number: number
  readonly name: string
  readonly enabled: boolean
  /** Whether it is the node selected in Studio. */
  readonly selected?: boolean
}

export interface CyanViewStudioFade {
  readonly enabled: boolean
  readonly durationMs: number
  readonly steps: number
}

export type CyanViewStudioFadeChange = Partial<CyanViewStudioFade>

export interface CyanViewStudioHttpClientContract {
  probe(): Promise<CyanViewStudioProbeResult>
  selectFeed(cameraId: string): Promise<void>
  selectFeedByFeedId(feedId: number): Promise<void>
  selectFeedByNumber(feedNumber: number): Promise<void>
  /** The feeds, Power Grades and FX presets of the open project. Changes nothing. */
  catalog(): Promise<CyanViewStudioCatalog>
  /** A feed's nodes in signal order. Changes nothing. */
  nodes(feed: string): Promise<readonly CyanViewStudioNode[]>
  fade(): Promise<CyanViewStudioFade>
  setFade(change: CyanViewStudioFadeChange): Promise<void>
  applyPowerGrade(feed: string, powerGrade: string): Promise<void>
  setNodeEnabled(feed: string, node: string, enabled: boolean): Promise<void>
  selectNode(feed: string, node: string): Promise<void>
  applyFxPreset(feed: string, preset: string): Promise<void>
  setPanelLock(locked: boolean): Promise<void>
  togglePanelLock(): Promise<void>
}

type CyanViewStudioFeedSelector =
  | Readonly<{ kind: 'camera'; cameraId: string }>
  | Readonly<{ kind: 'feed'; feedId: number }>
  | Readonly<{ kind: 'number'; feedNumber: number }>

export interface CyanViewStudioResponseReaderLike {
  read(): Promise<Readonly<{ done: boolean; value?: Uint8Array | undefined }>>
  cancel(): Promise<void>
  releaseLock(): void
}

export interface CyanViewStudioResponseLike {
  readonly status: number
  readonly headers: Readonly<{ get(name: string): string | null }>
  readonly body: Readonly<{ getReader(): CyanViewStudioResponseReaderLike }> | null
}

export interface CyanViewStudioFetch {
  (
    input: string,
    init: Readonly<{
      cache: 'no-store'
      credentials: 'omit'
      headers: Readonly<Record<string, string>>
      method: 'GET' | 'POST' | 'PUT'
      body?: string
      redirect: 'error'
      signal: AbortSignal
    }>,
  ): Promise<CyanViewStudioResponseLike>
}

export interface CyanViewStudioHttpClientOptions {
  readonly host: string
  readonly port: number
  readonly requestTimeoutMs: number
  readonly fetch?: CyanViewStudioFetch
  readonly scheduleTimeout?: (callback: () => void, delayMs: number) => unknown
  readonly clearTimeout?: (timer: unknown) => void
}

export class CyanViewStudioHttpClient implements CyanViewStudioHttpClientContract {
  readonly #origin: URL
  readonly #requestTimeoutMs: number
  readonly #fetch: CyanViewStudioFetch
  readonly #scheduleTimeout: (callback: () => void, delayMs: number) => unknown
  readonly #clearTimeout: (timer: unknown) => void
  /** Whether Studio's API description lists `/api/v1/selected-feed`; null until one was read. */
  #opensFeedsByReference: boolean | null = null

  constructor(options: CyanViewStudioHttpClientOptions) {
    this.#origin = cyanViewOrigin(options.host, options.port)
    this.#requestTimeoutMs = positiveTimeout(options.requestTimeoutMs)
    this.#fetch = options.fetch ?? ((input, init) => fetch(input, init))
    this.#scheduleTimeout =
      options.scheduleTimeout ?? ((callback, delayMs) => setTimeout(callback, delayMs))
    this.#clearTimeout =
      options.clearTimeout ??
      ((timer) => {
        clearTimeout(timer as ReturnType<typeof setTimeout>)
      })
  }

  async probe(): Promise<CyanViewStudioProbeResult> {
    return this.request('/api/openapi', 'GET', async (response) => {
      if (response.status !== 200) {
        await discardBody(response)
        throw response.status >= 300 && response.status < 400
          ? clientError('protocol_error')
          : clientError('unavailable')
      }
      const document = await parseBoundedJson(response)
      const contract = parseOpenApiContract(document)
      this.#opensFeedsByReference = contract.commands.includes('select-feed')
      return contract
    })
  }

  async selectFeed(cameraId: string): Promise<void> {
    return this.selectFeedBySelector({ kind: 'camera', cameraId })
  }

  async selectFeedByFeedId(feedId: number): Promise<void> {
    if (!Number.isSafeInteger(feedId)) throw clientError('invalid_request')
    return this.selectFeedBySelector({ kind: 'feed', feedId })
  }

  async selectFeedByNumber(feedNumber: number): Promise<void> {
    if (!Number.isSafeInteger(feedNumber) || feedNumber < 1)
      throw clientError('invalid_request')
    return this.selectFeedBySelector({ kind: 'number', feedNumber })
  }

  /**
   * Opens a feed with `/api/v1/selected-feed`. A Studio from before that call answers 404 for the
   * route, which did nothing, so it is asked with the older call that Studio has since deprecated.
   */
  private async selectFeedBySelector(selector: CyanViewStudioFeedSelector): Promise<void> {
    if (this.#opensFeedsByReference !== false) {
      try {
        await this.send(
          '/api/v1/selected-feed',
          'PUT',
          { feed: feedReference(selector) },
          accepted,
        )
        return
      } catch (error: unknown) {
        if (!(error instanceof CyanViewStudioHttpClientError) || error.code !== 'not_found')
          throw error
      }
    }
    await this.selectFeedByOlderCall(selector)
  }

  private async selectFeedByOlderCall(selector: CyanViewStudioFeedSelector): Promise<void> {
    const endpoint = new URL('/api/control/feed', this.#origin)
    if (selector.kind === 'camera') {
      endpoint.searchParams.set('camera_id', selector.cameraId)
    } else if (selector.kind === 'number') {
      endpoint.searchParams.set('feed_number', String(selector.feedNumber))
    } else {
      endpoint.searchParams.set('feed_id', String(selector.feedId))
    }
    await this.request(endpoint, 'POST', async (response) => {
      if (response.status === 404) {
        await discardBody(response)
        throw clientError(selector.kind === 'camera' ? 'camera_not_found' : 'feed_not_found')
      }
      if (response.status === 422) {
        await discardBody(response)
        throw clientError('invalid_request')
      }
      if (response.status !== 200) {
        await discardBody(response)
        throw response.status >= 300 && response.status < 400
          ? clientError('protocol_error')
          : clientError('unavailable')
      }
      const document = await parseBoundedJson(response)
      if (!SelectFeedResponseSchema.safeParse(document).success) {
        throw clientError('protocol_error')
      }
    })
  }

  async catalog(): Promise<CyanViewStudioCatalog> {
    return this.send('/api/v1/state', 'GET', undefined, (document) => {
      const state = parsed(StateSchema, document)
      return Object.freeze({
        studioOpen: state.studio_open ?? true,
        selectedFeed: state.selected_feed ?? null,
        panelsLocked: state.panels_locked ?? null,
        feeds: (state.feeds ?? []).map((feed) => ({
          id: feed.id,
          number: feed.number,
          name: feed.name ?? '',
          cameraId: feed.camera_id ?? null,
          powerGrade: feed.power_grade ?? null,
        })),
        powerGrades: state.power_grades ?? [],
        fxPresets: state.fx_presets ?? [],
      })
    })
  }

  async nodes(feed: string): Promise<readonly CyanViewStudioNode[]> {
    return this.send(`/api/v1/feeds/${segment(feed)}/nodes`, 'GET', undefined, (document) =>
      parsed(NodesSchema, document).nodes.map((node) => ({
        id: node.id,
        number: node.number,
        name: node.name,
        enabled: node.enabled,
        selected: node.selected ?? false,
      })),
    )
  }

  async fade(): Promise<CyanViewStudioFade> {
    return this.send('/api/v1/fade', 'GET', undefined, fadeFrom)
  }

  async setFade(change: CyanViewStudioFadeChange): Promise<void> {
    const body = {
      ...(change.enabled === undefined ? {} : { enabled: change.enabled }),
      ...(change.durationMs === undefined ? {} : { duration_ms: change.durationMs }),
      ...(change.steps === undefined ? {} : { steps: change.steps }),
    }
    if (
      Object.keys(body).length === 0 ||
      !inRange(change.durationMs, 0, 60_000) ||
      !inRange(change.steps, 0, 199)
    )
      throw clientError('invalid_request')
    const saved = await this.send('/api/v1/fade', 'PUT', body, fadeFrom, true)
    // Studio answers with the fade it now holds; one that differs was not taken.
    if (
      (change.enabled !== undefined && saved.enabled !== change.enabled) ||
      (change.durationMs !== undefined && saved.durationMs !== change.durationMs) ||
      (change.steps !== undefined && saved.steps !== change.steps)
    )
      throw clientError('not_saved')
  }

  async applyPowerGrade(feed: string, powerGrade: string): Promise<void> {
    await this.send(
      `/api/v1/feeds/${segment(feed)}/power-grade`,
      'PUT',
      { power_grade: reference(powerGrade) },
      accepted,
    )
  }

  async setNodeEnabled(feed: string, node: string, enabled: boolean): Promise<void> {
    await this.send(
      `/api/v1/feeds/${segment(feed)}/nodes/${segment(node)}`,
      'PUT',
      { enabled },
      accepted,
    )
  }

  async selectNode(feed: string, node: string): Promise<void> {
    await this.send(
      `/api/v1/feeds/${segment(feed)}/selected-node`,
      'PUT',
      { node: reference(node) },
      accepted,
    )
  }

  async applyFxPreset(feed: string, preset: string): Promise<void> {
    await this.send(
      `/api/v1/feeds/${segment(feed)}/fx-preset`,
      'PUT',
      { preset: reference(preset) },
      accepted,
    )
  }

  async setPanelLock(locked: boolean): Promise<void> {
    const saved = await this.send('/api/v1/panel-lock', 'PUT', { locked }, lockFrom, true)
    if (saved !== locked) throw clientError('not_saved')
  }

  async togglePanelLock(): Promise<void> {
    await this.send('/api/v1/panel-lock/toggle', 'POST', undefined, lockFrom, true)
  }

  /**
   * One `/api/v1` request. Studio answers 200 with what it now holds, or 202 when it passed the
   * command to the studio window without confirming the result. Its refusals carry a reason.
   */
  private async send<TResult>(
    path: string,
    method: 'GET' | 'POST' | 'PUT',
    body: Readonly<Record<string, unknown>> | undefined,
    read: (document: unknown) => TResult,
    saves = false,
  ): Promise<TResult> {
    return this.request(
      path,
      method,
      async (response) => {
        if (response.status === 200 || response.status === 202)
          return read(await parseBoundedJson(response))
        const code =
          response.status === 400 || response.status === 422
            ? 'invalid_request'
            : response.status === 404
              ? 'not_found'
              : response.status === 409
                ? 'studio_closed'
                : response.status === 500 && saves
                  ? 'not_saved'
                  : response.status >= 300 && response.status < 400
                    ? 'protocol_error'
                    : 'unavailable'
        if (code === 'protocol_error' || code === 'unavailable') {
          await discardBody(response)
          throw clientError(code)
        }
        throw clientError(code, await refusalReason(response))
      },
      body === undefined ? undefined : JSON.stringify(body),
    )
  }

  private async request<TResult>(
    path: string | URL,
    method: 'GET' | 'POST' | 'PUT',
    consume: (response: CyanViewStudioResponseLike) => Promise<TResult>,
    body?: string,
  ): Promise<TResult> {
    const endpoint = path instanceof URL ? path : new URL(path, this.#origin)
    const controller = new AbortController()
    const deadline = this.#scheduleTimeout(() => {
      controller.abort()
    }, this.#requestTimeoutMs)
    unrefTimer(deadline)
    try {
      const response = await this.#fetch(endpoint.href, {
        cache: 'no-store',
        credentials: 'omit',
        headers: Object.freeze({
          Accept: 'application/json',
          'Accept-Encoding': 'identity',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        }),
        method,
        ...(body === undefined ? {} : { body }),
        redirect: 'error',
        signal: controller.signal,
      })
      return await consume(response)
    } catch (error: unknown) {
      if (controller.signal.aborted) throw clientError('timeout')
      if (error instanceof CyanViewStudioHttpClientError) throw error
      throw clientError('unavailable')
    } finally {
      this.#clearTimeout(deadline)
    }
  }
}

export function createCyanViewStudioHttpClient(
  definition: CyanViewStudioConnectionDefinition,
): CyanViewStudioHttpClientContract {
  return new CyanViewStudioHttpClient({
    host: definition.host,
    port: definition.port,
    requestTimeoutMs: definition.requestTimeoutMs,
  })
}

async function parseBoundedJson(response: CyanViewStudioResponseLike): Promise<unknown> {
  let bytes: Uint8Array
  try {
    bytes = await readBoundedBody(response)
  } catch (error: unknown) {
    if (error instanceof CyanViewStudioHttpClientError) throw error
    throw clientError('protocol_error')
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown
  } catch {
    throw clientError('protocol_error')
  }
}

async function readBoundedBody(response: CyanViewStudioResponseLike): Promise<Uint8Array> {
  const declaredLength = response.headers.get('content-length')
  if (declaredLength !== null) {
    if (!/^(?:0|[1-9][0-9]*)$/u.test(declaredLength)) {
      await discardBody(response)
      throw clientError('protocol_error')
    }
    const length = Number(declaredLength)
    if (
      !Number.isSafeInteger(length) ||
      length < 1 ||
      length > CYANVIEW_STUDIO_RESPONSE_MAX_BYTES
    ) {
      await discardBody(response)
      throw clientError('protocol_error')
    }
  }
  if (response.body === null) throw clientError('protocol_error')

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let byteLength = 0
  let completed = false
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) {
        completed = true
        break
      }
      const value = chunk.value
      if (!(value instanceof Uint8Array) || value.byteLength === 0) {
        throw clientError('protocol_error')
      }
      byteLength += value.byteLength
      if (byteLength > CYANVIEW_STUDIO_RESPONSE_MAX_BYTES) {
        throw clientError('protocol_error')
      }
      chunks.push(value)
    }
  } finally {
    if (!completed) await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
  if (byteLength < 1) throw clientError('protocol_error')

  const bytes = new Uint8Array(byteLength)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

async function discardBody(response: CyanViewStudioResponseLike): Promise<void> {
  if (response.body === null) return
  const reader = response.body.getReader()
  try {
    await reader.cancel().catch(() => undefined)
  } finally {
    reader.releaseLock()
  }
}

function parseOpenApiContract(document: unknown): CyanViewStudioProbeResult {
  const root = record(document)
  const info = root === null ? null : record(root.info)
  const paths = root === null ? null : record(root.paths)
  const commands = (
    Object.keys(CYANVIEW_STUDIO_COMMAND_OPERATIONS) as CyanViewStudioCommand[]
  ).filter((command) => {
    const [path, method] = CYANVIEW_STUDIO_COMMAND_OPERATIONS[command]
    const operations = paths === null ? null : record(paths[path])
    return operations !== null && record(operations[method]) !== null
  })
  // The call that opens a feed by any reference. An older Studio has only the one that takes a
  // query parameter for each kind of reference, and says which of them it knows.
  const byReference = commands.includes('select-feed')
  const olderPath = paths === null ? null : record(paths['/api/control/feed'])
  const older = olderPath === null ? null : record(olderPath.post)
  const olderTakes = (name: string, type: 'integer' | 'string') =>
    older !== null && hasDirectOptionalQueryParameter(older, name, type)
  const rawVersion = info?.version
  if (typeof rawVersion !== 'string' || (!byReference && !olderTakes('camera_id', 'string'))) {
    throw clientError('protocol_error')
  }
  const version = rawVersion.trim()
  if (
    version.length === 0 ||
    Array.from(version).length > API_VERSION_MAX_CODE_POINTS ||
    /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/u.test(version)
  ) {
    throw clientError('protocol_error')
  }
  return Object.freeze({
    apiVersion: version,
    supportsFeedId: byReference || olderTakes('feed_id', 'integer'),
    supportsFeedNumber: byReference || olderTakes('feed_number', 'integer'),
    commands: Object.freeze(commands),
  })
}

/** A feed as `/api/v1` takes it: its number in the list, `id:42` or `camera:cam1`. */
function feedReference(selector: CyanViewStudioFeedSelector): number | string {
  switch (selector.kind) {
    case 'number':
      return selector.feedNumber
    case 'feed':
      return `id:${String(selector.feedId)}`
    case 'camera':
      return `camera:${selector.cameraId}`
  }
}

const StateSchema = z.object({
  studio_open: z.boolean().optional(),
  selected_feed: z.int().nullish(),
  panels_locked: z.boolean().nullish(),
  feeds: z
    .array(
      z.object({
        id: z.int(),
        number: z.int(),
        name: z.string().nullish(),
        camera_id: z.string().nullish(),
        power_grade: z.string().nullish(),
      }),
    )
    .optional(),
  power_grades: z.array(z.object({ id: z.int(), name: z.string() })).optional(),
  fx_presets: z.array(z.object({ number: z.int(), name: z.string() })).optional(),
})

const NodesSchema = z.object({
  nodes: z.array(
    z.object({
      id: z.string(),
      number: z.int(),
      name: z.string(),
      enabled: z.boolean(),
      selected: z.boolean().optional(),
    }),
  ),
})

const FadeSchema = z.object({
  enabled: z.boolean(),
  duration_ms: z.int().min(0),
  steps: z.int().min(0),
})

function parsed<TSchema extends z.ZodType>(schema: TSchema, document: unknown): z.infer<TSchema> {
  const result = schema.safeParse(document)
  if (!result.success) throw clientError('protocol_error')
  return result.data
}

function fadeFrom(document: unknown): CyanViewStudioFade {
  const fade = parsed(FadeSchema, document)
  return Object.freeze({
    enabled: fade.enabled,
    durationMs: fade.duration_ms,
    steps: fade.steps,
  })
}

function lockFrom(document: unknown): boolean {
  return parsed(z.object({ locked: z.boolean() }), document).locked
}

function accepted(document: unknown): void {
  parsed(z.object({ status: z.string() }), document)
}

function inRange(value: number | undefined, min: number, max: number): boolean {
  return value === undefined || (Number.isSafeInteger(value) && value >= min && value <= max)
}

/** A feed, node, Power Grade or preset as Studio takes it: a number, an `id:`, or a name. */
function reference(value: string): string {
  const text = typeof value === 'string' ? value.trim() : ''
  if (
    text.length === 0 ||
    Array.from(text).length > 255 ||
    /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/u.test(text)
  )
    throw clientError('invalid_request')
  return text
}

/** The same reference as one path segment. A dot segment would name another path. */
function segment(value: string): string {
  const text = reference(value)
  if (text === '.' || text === '..') throw clientError('invalid_request')
  return encodeURIComponent(text)
}

/** Studio's reason for a refusal, from `{ error: { message, details } }`, as one short line. */
async function refusalReason(response: CyanViewStudioResponseLike): Promise<string | null> {
  let document: unknown
  try {
    document = await parseBoundedJson(response)
  } catch {
    return null
  }
  const error = record(record(document)?.error)
  if (error === null) return null
  const details = Array.isArray(error.details)
    ? error.details.flatMap((value) => {
        const detail = record(value)
        return typeof detail?.message === 'string'
          ? [typeof detail.field === 'string' ? `${detail.field}: ${detail.message}` : detail.message]
          : []
      })
    : []
  const text = [typeof error.message === 'string' ? error.message : '', ...details.slice(0, 2)]
    .join(' ')
    .replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
  return text.length === 0 ? null : Array.from(text).slice(0, 160).join('')
}

function hasDirectOptionalQueryParameter(
  operation: Record<string, unknown>,
  name: string,
  type: 'integer' | 'string',
): boolean {
  const parameters = operation.parameters
  if (!Array.isArray(parameters)) return false
  return parameters.some((value) => {
    const parameter = record(value)
    const schema = parameter === null ? null : record(parameter.schema)
    return (
      parameter?.in === 'query' &&
      parameter.name === name &&
      (parameter.required === undefined || parameter.required === false) &&
      schema?.type === type
    )
  })
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function cyanViewOrigin(host: string, port: number): URL {
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
    throw clientError('protocol_error')
  }
  const sourceHost = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host
  let endpoint: URL
  try {
    endpoint = new URL(`http://${sourceHost}:${String(port)}/`)
  } catch {
    throw clientError('protocol_error')
  }
  if (
    endpoint.protocol !== 'http:' ||
    endpoint.username !== '' ||
    endpoint.password !== '' ||
    endpoint.pathname !== '/' ||
    endpoint.search !== '' ||
    endpoint.hash !== '' ||
    !matchesConfiguredPort(endpoint, port)
  ) {
    throw clientError('protocol_error')
  }
  return endpoint
}

function matchesConfiguredPort(endpoint: URL, port: number): boolean {
  return endpoint.port === String(port) || (port === 80 && endpoint.port === '')
}

function positiveTimeout(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1) throw clientError('protocol_error')
  return value
}

function unrefTimer(handle: unknown): void {
  if (typeof handle !== 'object' || handle === null || !('unref' in handle)) return
  const candidate = (handle as { readonly unref?: unknown }).unref
  if (typeof candidate === 'function') candidate.call(handle)
}

function clientError(
  code: CyanViewStudioHttpClientErrorCode,
  detail: string | null = null,
): CyanViewStudioHttpClientError {
  const messages = {
    unavailable: 'CyanView Studio is unavailable',
    timeout: 'CyanView Studio did not respond before the request timeout',
    camera_not_found: 'CyanView Studio could not find the requested camera',
    feed_not_found: 'CyanView Studio could not find the requested feed',
    invalid_request: 'CyanView Studio rejected the feed selection request',
    protocol_error: 'CyanView Studio returned an invalid response',
    studio_closed: 'No CyanView Studio window is open',
    not_found: 'CyanView Studio could not find what the command names',
    not_saved: 'CyanView Studio did not save the change',
  } as const
  return new CyanViewStudioHttpClientError(code, messages[code], detail)
}
