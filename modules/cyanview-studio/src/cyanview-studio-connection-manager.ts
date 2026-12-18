import { connectionCandidates } from '@hubble/module-contracts/settings'
import {
  ConnectionDefinitionsSchema,
  type CyanViewStudioConnectionDefinition,
} from './config.js'

import {
  CyanViewStudioHttpClientError,
  createCyanViewStudioHttpClient,
  type CyanViewStudioCatalog,
  type CyanViewStudioCommand,
  type CyanViewStudioFade,
  type CyanViewStudioHttpClientContract,
  type CyanViewStudioNode,
} from './cyanview-studio-http-client.js'

export type CyanViewStudioConnectionPhase = 'checking' | 'ready' | 'unavailable'

export type CyanViewStudioConnectionErrorCode =
  | 'cyanview_unconfigured'
  | 'cyanview_unavailable'
  | 'cyanview_timeout'
  | 'cyanview_camera_not_found'
  | 'cyanview_feed_not_found'
  | 'cyanview_feed_id_unsupported'
  | 'cyanview_feed_number_unsupported'
  | 'cyanview_invalid_request'
  | 'cyanview_protocol_error'
  | 'cyanview_studio_closed'
  | 'cyanview_not_found'
  | 'cyanview_not_saved'
  | 'cyanview_command_unsupported'

/** A feed as Studio takes it, or null for the feed open in Studio when the command is sent. */
export type CyanViewStudioFeedReference = string | null

/** On, off, or the opposite of what Studio holds now. */
export type CyanViewStudioSwitch = 'on' | 'off' | 'toggle'

export interface CyanViewStudioFadeRequest {
  /** `keep` leaves the fade on or off as it is and changes only the numbers given. */
  readonly state: CyanViewStudioSwitch | 'keep'
  readonly durationMs: number | null
  readonly steps: number | null
}

export class CyanViewStudioConnectionError extends Error {
  override readonly name = 'CyanViewStudioConnectionError'

  constructor(
    readonly code: CyanViewStudioConnectionErrorCode,
    message: string,
  ) {
    super(message)
  }
}

export interface ManagedCyanViewStudioConnectionSnapshot {
  readonly definition: CyanViewStudioConnectionDefinition
  readonly phase: CyanViewStudioConnectionPhase
  readonly apiVersion: string | null
  readonly supportsFeedId: boolean | null
  readonly supportsFeedNumber: boolean | null
  /** The commands Studio's API lists; null until Studio has answered. */
  readonly commands: readonly CyanViewStudioCommand[] | null
  readonly lastEventAt: string | null
  readonly lastError: string | null
}

export type CyanViewStudioConnectionManagerListener = (
  snapshots: readonly ManagedCyanViewStudioConnectionSnapshot[],
) => void

export interface CyanViewStudioConnectionManagerContract {
  reconcile(connections: readonly unknown[]): void
  refresh(): void
  selectFeed(connectionId: string, cameraId: string): Promise<void>
  selectFeedByFeedId(connectionId: string, feedId: number): Promise<void>
  selectFeedByNumber(connectionId: string, feedNumber: number): Promise<void>
  setLutFade(connectionId: string, request: CyanViewStudioFadeRequest): Promise<void>
  applyPowerGrade(
    connectionId: string,
    feed: CyanViewStudioFeedReference,
    powerGrade: string,
  ): Promise<void>
  setNodeState(
    connectionId: string,
    feed: CyanViewStudioFeedReference,
    node: string,
    state: CyanViewStudioSwitch,
  ): Promise<void>
  selectNode(connectionId: string, feed: CyanViewStudioFeedReference, node: string): Promise<void>
  applyFxPreset(
    connectionId: string,
    feed: CyanViewStudioFeedReference,
    preset: string,
  ): Promise<void>
  setPanelLock(connectionId: string, state: CyanViewStudioSwitch): Promise<void>
  /** Reads for choice lists. They send no command and leave the connection's state alone. */
  catalog(connectionId: string): Promise<CyanViewStudioCatalog>
  nodes(connectionId: string, feed: string): Promise<readonly CyanViewStudioNode[]>
  fade(connectionId: string): Promise<CyanViewStudioFade>
  snapshots(): readonly ManagedCyanViewStudioConnectionSnapshot[]
  subscribe(listener: CyanViewStudioConnectionManagerListener): () => void
  stop(): void
}

export type CyanViewStudioManagedClientFactory = (
  definition: CyanViewStudioConnectionDefinition,
) => CyanViewStudioHttpClientContract

export interface CyanViewStudioConnectionManagerOptions {
  readonly createClient?: CyanViewStudioManagedClientFactory
  readonly now?: () => Date
}

interface QueueItem {
  readonly generation: number
  readonly run: () => Promise<unknown>
  readonly resolve: (value: unknown) => void
  readonly reject: (error: unknown) => void
}

interface ManagedEntry {
  definition: CyanViewStudioConnectionDefinition
  readonly client: CyanViewStudioHttpClientContract
  phase: CyanViewStudioConnectionPhase
  apiVersion: string | null
  supportsFeedId: boolean | null
  supportsFeedNumber: boolean | null
  commands: readonly CyanViewStudioCommand[] | null
  lastEventAt: string | null
  lastError: string | null
  generation: number
  removed: boolean
  running: boolean
  readonly queue: QueueItem[]
}

export class CyanViewStudioConnectionManager implements CyanViewStudioConnectionManagerContract {
  readonly #entries = new Map<string, ManagedEntry>()
  readonly #listeners = new Set<CyanViewStudioConnectionManagerListener>()
  readonly #createClient: CyanViewStudioManagedClientFactory
  readonly #now: () => Date
  #stopped = false

  constructor(options: CyanViewStudioConnectionManagerOptions = {}) {
    this.#createClient = options.createClient ?? createCyanViewStudioHttpClient
    this.#now = options.now ?? (() => new Date())
  }

  reconcile(connectionValues: readonly unknown[]): void {
    this.assertRunning()
    const connections = ConnectionDefinitionsSchema.parse(
      structuredClone(connectionCandidates(connectionValues, 'cyanview-studio')),
    )
    const enabled = new Map<string, CyanViewStudioConnectionDefinition>(
      connections
        .filter(
          (connection): connection is CyanViewStudioConnectionDefinition =>
            connection.type === 'cyanview-studio' && connection.enabled,
        )
        .map((definition) => [definition.connectionId, definition]),
    )

    for (const [connectionId, entry] of this.#entries) {
      const definition = enabled.get(connectionId)
      if (definition === undefined || requiresNewClient(entry.definition, definition)) {
        this.removeEntry(connectionId, entry)
      } else {
        entry.definition = definition
        enabled.delete(connectionId)
      }
    }

    for (const definition of enabled.values()) this.addEntry(definition)
    this.emit()
  }

  refresh(): void {
    this.assertRunning()
    for (const [connectionId, entry] of this.#entries) this.queueProbe(connectionId, entry)
  }

  selectFeed(connectionId: string, cameraIdValue: string): Promise<void> {
    this.assertRunning()
    const entry = this.#entries.get(connectionId)
    if (entry === undefined || entry.removed) {
      return Promise.reject(connectionError('cyanview_unconfigured'))
    }
    const cameraId = canonicalCameraId(cameraIdValue)
    if (cameraId === null) return Promise.reject(connectionError('cyanview_unconfigured'))

    return this.enqueueSelection(connectionId, entry, () => entry.client.selectFeed(cameraId))
  }

  selectFeedByFeedId(connectionId: string, feedId: number): Promise<void> {
    this.assertRunning()
    const entry = this.#entries.get(connectionId)
    if (entry === undefined || entry.removed || !Number.isSafeInteger(feedId)) {
      return Promise.reject(connectionError('cyanview_unconfigured'))
    }

    return this.enqueueSelection(connectionId, entry, () => {
      if (entry.supportsFeedId === false) {
        return Promise.reject(connectionError('cyanview_feed_id_unsupported'))
      }
      return entry.client.selectFeedByFeedId(feedId)
    })
  }

  selectFeedByNumber(connectionId: string, feedNumber: number): Promise<void> {
    this.assertRunning()
    const entry = this.#entries.get(connectionId)
    if (entry === undefined || entry.removed) {
      return Promise.reject(connectionError('cyanview_unconfigured'))
    }
    if (!Number.isSafeInteger(feedNumber) || feedNumber < 1) {
      return Promise.reject(connectionError('cyanview_invalid_request'))
    }

    return this.enqueueSelection(connectionId, entry, () => {
      if (entry.supportsFeedNumber === false) {
        return Promise.reject(connectionError('cyanview_feed_number_unsupported'))
      }
      return entry.client.selectFeedByNumber(feedNumber)
    })
  }

  setLutFade(connectionId: string, request: CyanViewStudioFadeRequest): Promise<void> {
    if (request.state === 'keep' && request.durationMs === null && request.steps === null)
      return Promise.reject(
        connectionError(
          'cyanview_invalid_request',
          'This row changes nothing. Choose a State, or enter a fade duration or steps.',
        ),
      )
    return this.command(connectionId, 'lut-fade', async (client) => {
      const enabled =
        request.state === 'keep'
          ? undefined
          : request.state === 'toggle'
            ? !(await client.fade()).enabled
            : request.state === 'on'
      await client.setFade({
        ...(enabled === undefined ? {} : { enabled }),
        ...(request.durationMs === null ? {} : { durationMs: request.durationMs }),
        ...(request.steps === null ? {} : { steps: request.steps }),
      })
    })
  }

  applyPowerGrade(
    connectionId: string,
    feed: CyanViewStudioFeedReference,
    powerGrade: string,
  ): Promise<void> {
    return this.command(connectionId, 'power-grade', async (client) => {
      await client.applyPowerGrade(await feedFor(client, feed), powerGrade)
    })
  }

  setNodeState(
    connectionId: string,
    feed: CyanViewStudioFeedReference,
    node: string,
    state: CyanViewStudioSwitch,
  ): Promise<void> {
    return this.command(connectionId, 'node-state', async (client) => {
      const target = await feedFor(client, feed)
      if (state !== 'toggle') {
        await client.setNodeEnabled(target, node, state === 'on')
        return
      }
      // Studio has no toggle for a node, so read the node and send the opposite.
      const current = findCyanViewStudioNode(await client.nodes(target), node)
      if (current === undefined)
        throw connectionError(
          'cyanview_not_found',
          `CyanView Studio has no node "${node.trim()}" on ${
            feed === null ? 'the active feed' : `feed ${feed.trim()}`
          }`,
        )
      await client.setNodeEnabled(target, node, !current.enabled)
    })
  }

  selectNode(
    connectionId: string,
    feed: CyanViewStudioFeedReference,
    node: string,
  ): Promise<void> {
    return this.command(connectionId, 'select-node', async (client) => {
      await client.selectNode(await feedFor(client, feed), node)
    })
  }

  applyFxPreset(
    connectionId: string,
    feed: CyanViewStudioFeedReference,
    preset: string,
  ): Promise<void> {
    return this.command(connectionId, 'fx-preset', async (client) => {
      await client.applyFxPreset(await feedFor(client, feed), preset)
    })
  }

  setPanelLock(connectionId: string, state: CyanViewStudioSwitch): Promise<void> {
    return this.command(connectionId, 'panel-lock', (client) =>
      state === 'toggle' ? client.togglePanelLock() : client.setPanelLock(state === 'on'),
    )
  }

  catalog(connectionId: string): Promise<CyanViewStudioCatalog> {
    return this.read(connectionId, (client) => client.catalog())
  }

  nodes(connectionId: string, feed: string): Promise<readonly CyanViewStudioNode[]> {
    return this.read(connectionId, (client) => client.nodes(feed))
  }

  fade(connectionId: string): Promise<CyanViewStudioFade> {
    return this.read(connectionId, (client) => client.fade())
  }

  /** One command, in turn with the connection's other commands. */
  private command(
    connectionId: string,
    command: CyanViewStudioCommand,
    run: (client: CyanViewStudioHttpClientContract) => Promise<void>,
  ): Promise<void> {
    this.assertRunning()
    const entry = this.#entries.get(connectionId)
    if (entry === undefined || entry.removed)
      return Promise.reject(connectionError('cyanview_unconfigured'))
    return this.enqueueSelection(
      connectionId,
      entry,
      () => {
        // An older Studio's API description does not list the command: say so, send nothing.
        if (entry.commands !== null && !entry.commands.includes(command))
          return Promise.reject(connectionError('cyanview_command_unsupported'))
        return run(entry.client)
      },
      mapCommandError,
    )
  }

  private async read<TResult>(
    connectionId: string,
    run: (client: CyanViewStudioHttpClientContract) => Promise<TResult>,
  ): Promise<TResult> {
    this.assertRunning()
    const entry = this.#entries.get(connectionId)
    if (entry === undefined || entry.removed) throw connectionError('cyanview_unconfigured')
    try {
      return await run(entry.client)
    } catch (error: unknown) {
      throw error instanceof CyanViewStudioConnectionError ? error : mapCommandError(error)
    }
  }

  private enqueueSelection(
    connectionId: string,
    entry: ManagedEntry,
    select: () => Promise<void>,
    mapError: (error: unknown) => CyanViewStudioConnectionError = mapClientError,
  ): Promise<void> {
    return this.enqueue(entry, async () => {
      try {
        await select()
      } catch (error: unknown) {
        const mapped =
          error instanceof CyanViewStudioConnectionError ? error : mapError(error)
        if (!actionLocal(mapped.code) && this.isCurrent(connectionId, entry)) {
          this.markUnavailable(entry, mapped.message)
          this.emit()
        }
        throw mapped
      }

      if (this.isCurrent(connectionId, entry)) {
        entry.phase = 'ready'
        entry.lastEventAt = this.timestamp()
        entry.lastError = null
        this.emit()
      }
    })
  }

  snapshots(): readonly ManagedCyanViewStudioConnectionSnapshot[] {
    return Object.freeze([...this.#entries.values()].map(managedSnapshot))
  }

  subscribe(listener: CyanViewStudioConnectionManagerListener): () => void {
    if (this.#stopped) {
      try {
        listener(Object.freeze([]))
      } catch {
        // Status observers cannot affect a stopped transport.
      }
      return () => undefined
    }
    this.#listeners.add(listener)
    try {
      listener(this.snapshots())
    } catch {
      // Status observers cannot affect the HTTP transport.
    }
    return () => {
      this.#listeners.delete(listener)
    }
  }

  stop(): void {
    if (this.#stopped) return
    for (const [connectionId, entry] of this.#entries) this.removeEntry(connectionId, entry)
    this.emit()
    this.#listeners.clear()
    this.#stopped = true
  }

  private addEntry(definition: CyanViewStudioConnectionDefinition): void {
    const entry: ManagedEntry = {
      definition,
      client: this.#createClient(definition),
      phase: 'checking',
      apiVersion: null,
      supportsFeedId: null,
      supportsFeedNumber: null,
      commands: null,
      lastEventAt: null,
      lastError: null,
      generation: 1,
      removed: false,
      running: false,
      queue: [],
    }
    this.#entries.set(definition.connectionId, entry)
    this.queueProbe(definition.connectionId, entry)
  }

  private removeEntry(connectionId: string, entry: ManagedEntry): void {
    if (this.#entries.get(connectionId) !== entry) return
    this.#entries.delete(connectionId)
    entry.removed = true
    entry.supportsFeedId = null
    entry.supportsFeedNumber = null
    entry.commands = null
    entry.generation += 1
    const error = connectionError('cyanview_unconfigured')
    for (const item of entry.queue.splice(0)) item.reject(error)
  }

  private queueProbe(connectionId: string, entry: ManagedEntry): void {
    void this.enqueue(entry, async () => {
      if (this.isCurrent(connectionId, entry)) {
        entry.phase = 'checking'
        entry.apiVersion = null
        entry.supportsFeedId = null
        entry.supportsFeedNumber = null
        entry.commands = null
        entry.lastError = null
        this.emit()
      }
      try {
        const result = await entry.client.probe()
        if (this.isCurrent(connectionId, entry)) {
          entry.phase = 'ready'
          entry.apiVersion = result.apiVersion
          entry.supportsFeedId = result.supportsFeedId
          entry.supportsFeedNumber = result.supportsFeedNumber
          entry.commands = result.commands
          entry.lastEventAt = this.timestamp()
          entry.lastError = null
          this.emit()
        }
      } catch (error: unknown) {
        const mapped = mapClientError(error)
        if (this.isCurrent(connectionId, entry)) {
          entry.supportsFeedId = null
          entry.supportsFeedNumber = null
          entry.commands = null
          this.markUnavailable(entry, mapped.message)
          this.emit()
        }
        throw mapped
      }
    }).catch(() => undefined)
  }

  private enqueue<TResult>(
    entry: ManagedEntry,
    operation: () => Promise<TResult>,
  ): Promise<TResult> {
    if (entry.removed) return Promise.reject(connectionError('cyanview_unconfigured'))
    const generation = entry.generation
    const result = new Promise<TResult>((resolve, reject) => {
      entry.queue.push({
        generation,
        run: operation,
        resolve: (value) => {
          resolve(value as TResult)
        },
        reject,
      })
    })
    this.runNext(entry)
    return result
  }

  private runNext(entry: ManagedEntry): void {
    if (entry.running) return
    const item = entry.queue.shift()
    if (item === undefined) return
    if (entry.removed || item.generation !== entry.generation) {
      item.reject(connectionError('cyanview_unconfigured'))
      this.runNext(entry)
      return
    }
    entry.running = true
    void item
      .run()
      .then(item.resolve, item.reject)
      .finally(() => {
        entry.running = false
        this.runNext(entry)
      })
  }

  private isCurrent(connectionId: string, entry: ManagedEntry): boolean {
    return !entry.removed && this.#entries.get(connectionId) === entry
  }

  private markUnavailable(entry: ManagedEntry, message: string): void {
    entry.phase = 'unavailable'
    entry.apiVersion = null
    entry.lastEventAt = this.timestamp()
    entry.lastError = message
  }

  private timestamp(): string {
    const value = this.#now()
    if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
      throw new Error('CyanView Studio clock returned an invalid date')
    }
    return value.toISOString()
  }

  private emit(): void {
    if (this.#listeners.size === 0) return
    const snapshots = this.snapshots()
    for (const listener of this.#listeners) {
      try {
        listener(snapshots)
      } catch {
        // Status observers cannot affect the HTTP transport or sibling connections.
      }
    }
  }

  private assertRunning(): void {
    if (this.#stopped) throw new Error('CyanView Studio connection manager is stopped')
  }
}

function managedSnapshot(entry: ManagedEntry): ManagedCyanViewStudioConnectionSnapshot {
  return Object.freeze({
    definition: entry.definition,
    phase: entry.phase,
    apiVersion: entry.apiVersion,
    supportsFeedId: entry.supportsFeedId,
    supportsFeedNumber: entry.supportsFeedNumber,
    commands: entry.commands,
    lastEventAt: entry.lastEventAt,
    lastError: entry.lastError,
  })
}

function requiresNewClient(
  current: CyanViewStudioConnectionDefinition,
  next: CyanViewStudioConnectionDefinition,
): boolean {
  return (
    current.host !== next.host ||
    current.port !== next.port ||
    current.requestTimeoutMs !== next.requestTimeoutMs
  )
}

function canonicalCameraId(value: string): string | null {
  if (typeof value !== 'string') return null
  const cameraId = value.trim()
  return cameraId.length > 0 && Buffer.byteLength(cameraId, 'utf8') <= 64 ? cameraId : null
}

function mapClientError(error: unknown): CyanViewStudioConnectionError {
  if (!(error instanceof CyanViewStudioHttpClientError)) {
    return connectionError('cyanview_protocol_error')
  }
  const codeByClientError = {
    unavailable: 'cyanview_unavailable',
    timeout: 'cyanview_timeout',
    camera_not_found: 'cyanview_camera_not_found',
    feed_not_found: 'cyanview_feed_not_found',
    invalid_request: 'cyanview_invalid_request',
    protocol_error: 'cyanview_protocol_error',
    studio_closed: 'cyanview_studio_closed',
    not_found: 'cyanview_not_found',
    not_saved: 'cyanview_not_saved',
  } as const
  return connectionError(codeByClientError[error.code])
}

/** A command's failure, with Studio's own reason when it gave one. */
function mapCommandError(error: unknown): CyanViewStudioConnectionError {
  const mapped = mapClientError(error)
  const detail = error instanceof CyanViewStudioHttpClientError ? error.detail : null
  if (mapped.code === 'cyanview_invalid_request')
    return connectionError(
      mapped.code,
      detail === null
        ? "CyanView Studio refused the command. Check this row's values."
        : `CyanView Studio refused the command: ${detail}`,
    )
  if (
    detail !== null &&
    (mapped.code === 'cyanview_not_found' || mapped.code === 'cyanview_not_saved')
  )
    return connectionError(mapped.code, `CyanView Studio: ${detail}`)
  return mapped
}

/**
 * The feed a command goes to: the one the row names, or with none named, the feed open in Studio
 * now. That one is sent as `id:` and its id, which stays the same if the list is reordered between
 * the read and the command.
 */
export async function resolveCyanViewStudioFeed(
  readCatalog: () => Promise<CyanViewStudioCatalog>,
  feed: CyanViewStudioFeedReference,
): Promise<string> {
  if (feed !== null && feed.trim() !== '') return feed
  const catalog = await readCatalog()
  if (!catalog.studioOpen) throw connectionError('cyanview_studio_closed')
  const active = catalog.feeds.find((item) => item.number === catalog.selectedFeed)
  if (active === undefined)
    throw connectionError(
      'cyanview_not_found',
      'No feed is open in CyanView Studio. Open one in Studio, or enter Feed.',
    )
  return `id:${String(active.id)}`
}

function feedFor(
  client: CyanViewStudioHttpClientContract,
  feed: CyanViewStudioFeedReference,
): Promise<string> {
  return resolveCyanViewStudioFeed(() => client.catalog(), feed)
}

/**
 * The node a reference names, as Studio reads it: digits are the number in the graph, `id:` and
 * an id is that node, and anything else is a name, matched without case, the first one winning.
 */
export function findCyanViewStudioNode(
  nodes: readonly CyanViewStudioNode[],
  reference: string,
): CyanViewStudioNode | undefined {
  const text = reference.trim()
  if (/^[0-9]+$/u.test(text)) return nodes.find((node) => node.number === Number(text))
  if (text.startsWith('id:')) return nodes.find((node) => node.id === text.slice(3).trim())
  const name = text.toLocaleLowerCase('en-US')
  return nodes.find((node) => node.name.toLocaleLowerCase('en-US') === name)
}

function actionLocal(code: CyanViewStudioConnectionErrorCode): boolean {
  return (
    code === 'cyanview_camera_not_found' ||
    code === 'cyanview_feed_not_found' ||
    code === 'cyanview_invalid_request' ||
    code === 'cyanview_feed_id_unsupported' ||
    code === 'cyanview_feed_number_unsupported' ||
    code === 'cyanview_studio_closed' ||
    code === 'cyanview_not_found' ||
    code === 'cyanview_not_saved' ||
    code === 'cyanview_command_unsupported'
  )
}

function connectionError(
  code: CyanViewStudioConnectionErrorCode,
  message?: string,
): CyanViewStudioConnectionError {
  const messages = {
    cyanview_unconfigured: 'CyanView Studio connection is unavailable',
    cyanview_unavailable: 'CyanView Studio is unavailable',
    cyanview_timeout: 'CyanView Studio did not respond before the request timeout',
    cyanview_camera_not_found: 'CyanView Studio could not find the requested camera',
    cyanview_feed_not_found: 'CyanView Studio could not find the requested feed',
    cyanview_feed_id_unsupported:
      'This saved action uses a database Feed ID; add Select Feed and enter the feed number shown in Studio',
    cyanview_feed_number_unsupported:
      'This Studio API does not support feed-number selection; update Studio to use Select Feed',
    cyanview_invalid_request: 'CyanView Studio rejected the feed selection request',
    cyanview_protocol_error: 'CyanView Studio returned an invalid response',
    cyanview_studio_closed:
      'No CyanView Studio window is open. Open the project in Studio, then press again.',
    cyanview_not_found:
      'CyanView Studio could not find what this row names. Check Feed and the name or number.',
    cyanview_not_saved: 'CyanView Studio did not save the change. Press again.',
    cyanview_command_unsupported:
      'This CyanView Studio does not have this command. Update CyanView Studio.',
  } as const
  return new CyanViewStudioConnectionError(code, message ?? messages[code])
}
