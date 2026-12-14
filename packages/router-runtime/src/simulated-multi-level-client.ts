import type {
  OgpCrosspoint,
  OgpLevel,
  OgpRouterLabel,
  UltrixOgpConnectionPhase,
  UltrixOgpSnapshot,
} from '@hubble/protocol-ultrix-ogp'
import type {
  MultiLevelRouterClientEvent,
  MultiLevelRouterConnectionDefinition,
  MultiLevelRouterManagedClient,
} from './multi-level-types.js'
import {
  SIMULATED_ROUTER_LATENCY_MS,
  SimulatedCommandQueue,
  assertAddress,
  initialSource,
  simulatedLatency,
  type SimulatedRouterOptions,
} from './simulated-router.js'
import {
  QuartzSalvoMemory,
  quartzSalvoRefused,
  quartzSalvoReply,
  quartzSalvoStoreSteps,
  type QuartzSalvoCrosspoint,
} from './quartz-salvos.js'

const EMPTY = Object.freeze([]) as readonly never[]
const QUARTZ_LEVEL_LETTERS = 'VABCDEFGHIJKLMNOPQRSTUWXYZ'
/** Quartz reports a destination locked from any panel as owner 255. */
const QUARTZ_LOCKED = 255
/** The stand-in Ultrix's sources and destinations when Sources or Destinations to load is Max. */
const SIMULATED_ULTRIX_SIZE = 152
/** The largest size setting, which the settings form shows as Max. */
const WHOLE_ROUTER_SIZE = 65_536

/**
 * A simulated Ultrix or Quartz, sized by Sources, Destinations and Levels. Every
 * level of each output starts on the input with the same number, and routes
 * stay while the module runs, as a router keeps them between client connections.
 */
export class SimulatedMultiLevelRouterClient implements MultiLevelRouterManagedClient {
  readonly #listeners = new Set<(event: MultiLevelRouterClientEvent) => void>()
  readonly #queue = new SimulatedCommandQueue()
  /** Sources by destination, one entry per level. */
  readonly #routes = new Map<number, number[]>()
  #sources: readonly OgpRouterLabel[]
  #destinations: readonly OgpRouterLabel[]
  readonly #levels: readonly OgpLevel[]
  readonly #multiSetEnabled: boolean
  readonly #latencyMs: number
  readonly label: string
  readonly sourceCount: number
  readonly destinationCount: number
  readonly levelCount: number
  #phase: UltrixOgpConnectionPhase = 'disconnected'
  #epoch = 0
  #revision = 0
  #catalogRevision = 0
  #connecting: Promise<void> | null = null
  #snapshot: UltrixOgpSnapshot | null = null
  /** An Ultrix says how many sources and destinations it has; a Quartz does not. */
  readonly #reportsSize: boolean

  constructor(
    definition: MultiLevelRouterConnectionDefinition,
    options: SimulatedRouterOptions = {},
  ) {
    const quartz = definition.type === 'evertz-quartz'
    // No size, or Max, on a real Ultrix means every source it reports. The stand-in has no size
    // of its own, so it takes the 152 by 152 of a mid-size frame.
    const wholeRouter = (limit: number | undefined) =>
      !quartz && (limit === undefined || limit === WHOLE_ROUTER_SIZE)
    this.sourceCount = wholeRouter(definition.sourceLimit)
      ? SIMULATED_ULTRIX_SIZE
      : (definition.sourceLimit as number)
    this.destinationCount = wholeRouter(definition.destinationLimit)
      ? SIMULATED_ULTRIX_SIZE
      : (definition.destinationLimit as number)
    this.levelCount = definition.levels
    assertAddress(this.sourceCount, 65_536, 'Simulated router sources')
    assertAddress(this.destinationCount, 65_536, 'Simulated router destinations')
    assertAddress(this.levelCount, quartz ? QUARTZ_LEVEL_LETTERS.length : 256, 'Simulated router levels')
    this.label = quartz ? 'Simulated Quartz' : 'Simulated Ultrix'
    this.#reportsSize = !quartz
    this.#multiSetEnabled = !quartz
    this.#latencyMs = options.latencyMs ?? SIMULATED_ROUTER_LATENCY_MS
    this.#sources = labels('Source', this.sourceCount)
    this.#destinations = labels('Destination', this.destinationCount)
    // Quartz names its levels by letter, V first. An Ultrix of 17 levels is video and 16 audio.
    this.#levels = Object.freeze(
      Array.from({ length: this.levelCount }, (_, index) =>
        Object.freeze({
          level: index + 1,
          label: quartz
            ? (QUARTZ_LEVEL_LETTERS[index] ?? '')
            : index === 0
              ? 'Video'
              : `Audio ${String(index)}`,
        }),
      ),
    )
    for (let destination = 1; destination <= this.destinationCount; destination += 1)
      this.#routes.set(
        destination,
        Array.from({ length: this.levelCount }, () =>
          initialSource(destination, this.sourceCount),
        ),
      )
  }

  connect(): Promise<void> {
    if (this.#phase === 'connected') return Promise.resolve()
    if (this.#connecting !== null) return this.#connecting
    const epoch = ++this.#epoch
    this.#transition('connecting')
    const connecting = simulatedLatency(this.#latencyMs).then(() => {
      if (epoch !== this.#epoch) throw new Error(`${this.label} connection was closed`)
      this.#revision += 1
      this.#catalogRevision += 1
      this.#transition('connected')
    })
    this.#connecting = connecting
    const clear = () => {
      if (this.#connecting === connecting) this.#connecting = null
    }
    connecting.then(clear, clear)
    return connecting
  }

  disconnect(): void {
    this.#epoch += 1
    this.#connecting = null
    if (this.#phase !== 'disconnected') this.#transition('disconnected')
  }

  snapshot(): UltrixOgpSnapshot {
    this.#snapshot ??= this.#buildSnapshot()
    return this.#snapshot
  }

  subscribe(listener: (event: MultiLevelRouterClientEvent) => void): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  refreshNames(): Promise<void> {
    return this.command(() => {
      this.#catalogRevision += 1
      this.#invalidate()
      const snapshot = this.snapshot()
      this.emit({
        type: 'names',
        names: Object.freeze({
          revision: snapshot.catalogRevision,
          sources: snapshot.sources,
          destinations: snapshot.destinations,
        }),
      })
    })
  }

  /** The names as the router's database lists them. */
  nameLists(): {
    readonly sources: readonly OgpRouterLabel[]
    readonly destinations: readonly OgpRouterLabel[]
  } {
    return { sources: this.#sources, destinations: this.#destinations }
  }

  /**
   * Renames like the real router's database: every change applies or none does, a name that
   * changed meanwhile is refused.
   */
  rename(
    changes: readonly {
      readonly kind: 'source' | 'destination'
      readonly address: number
      readonly expectedName: string
      readonly name?: string | undefined
      readonly description?: string | undefined
    }[],
    signal?: AbortSignal,
  ): Promise<void> {
    return this.command(() => {
      const next = { source: [...this.#sources], destination: [...this.#destinations] }
      for (const change of changes) {
        const list = next[change.kind]
        const row = list[change.address - 1]
        const label = `${change.kind === 'source' ? 'Source' : 'Destination'} ${String(change.address)}`
        if (row === undefined) throw new Error(`The router no longer has ${label}`)
        if (row.label !== change.expectedName)
          throw new Error(`${label} is now called ${row.label} on the router`)
        list[change.address - 1] = Object.freeze({
          address: row.address,
          label: change.name ?? row.label,
          description:
            change.description === undefined
              ? row.description
              : change.description.length > 0
                ? change.description
                : null,
        })
      }
      this.#sources = Object.freeze(next.source)
      this.#destinations = Object.freeze(next.destination)
    }, signal)
  }

  refreshRoutes(): Promise<void> {
    return this.command(() => undefined)
  }

  async readDestination(
    destination: number,
    levels?: readonly number[],
  ): Promise<readonly OgpCrosspoint[]> {
    assertAddress(destination, this.destinationCount, 'destination')
    const selected = this.#selectLevels(levels)
    return this.command(() => {
      const sources = this.#routes.get(destination) ?? []
      return Object.freeze(
        selected.map((level) =>
          Object.freeze({ destination, level, source: sources[level - 1] ?? null }),
        ),
      )
    })
  }

  async setCrosspoint(input: {
    readonly source: number
    readonly destination: number
    readonly levels?: readonly number[]
  }): Promise<void> {
    assertAddress(input.source, this.sourceCount, 'source')
    assertAddress(input.destination, this.destinationCount, 'destination')
    const levels = this.#selectLevels(input.levels)
    return this.command(() => {
      this.checkWritable(input.destination)
      const sources = this.#routes.get(input.destination)
      if (sources === undefined) throw new Error(`${this.label} has no such destination`)
      const changed: OgpCrosspoint[] = []
      for (const level of levels) {
        if (sources[level - 1] === input.source) continue
        sources[level - 1] = input.source
        changed.push(
          Object.freeze({ destination: input.destination, level, source: input.source }),
        )
      }
      if (changed.length === 0) return
      const previousRevision = this.#revision
      this.#revision += 1
      this.#invalidate()
      const [only] = changed
      if (changed.length === 1 && only !== undefined)
        this.emit({ type: 'route', crosspoint: only, previousRevision, revision: this.#revision })
      else
        this.emit({
          type: 'routes',
          crosspoints: Object.freeze(changed),
          previousRevision,
          revision: this.#revision,
        })
    })
  }

  /** Puts one level of a destination on a source, as a fired salvo does, and says so. */
  protected applyRoute(destination: number, level: number, source: number): void {
    const sources = this.#routes.get(destination)
    if (sources === undefined || level < 1 || level > this.levelCount) return
    if (sources[level - 1] === source) return
    sources[level - 1] = source
    const previousRevision = this.#revision
    this.#revision += 1
    this.#invalidate()
    this.emit({
      type: 'route',
      crosspoint: Object.freeze({ destination, level, source }),
      previousRevision,
      revision: this.#revision,
    })
  }

  /** A router subclass refuses a write here, as Quartz does for a locked destination. */
  protected checkWritable(_destination: number): void {}

  protected get connected(): boolean {
    return this.#phase === 'connected'
  }

  protected command<T>(operation: () => T, signal?: AbortSignal): Promise<T> {
    try {
      this.#requireConnected()
      signal?.throwIfAborted()
    } catch (error) {
      return Promise.reject(error as Error)
    }
    const epoch = this.#epoch
    return this.#queue.run(async () => {
      this.#requireConnected(epoch)
      await simulatedLatency(this.#latencyMs)
      this.#requireConnected(epoch)
      signal?.throwIfAborted()
      return operation()
    })
  }

  protected emit(event: MultiLevelRouterClientEvent): void {
    for (const listener of [...this.#listeners]) {
      try {
        listener(event)
      } catch {
        // Observers cannot interrupt the simulated router.
      }
    }
  }

  #selectLevels(levels: readonly number[] | undefined): readonly number[] {
    const selected =
      levels === undefined || levels.length === 0
        ? Array.from({ length: this.levelCount }, (_, index) => index + 1)
        : [...levels]
    const unique = new Set<number>()
    for (const level of selected) {
      assertAddress(level, this.levelCount, 'level')
      if (unique.has(level)) throw new Error(`Duplicate route level ${String(level)}`)
      unique.add(level)
    }
    return Object.freeze([...unique].sort((left, right) => left - right))
  }

  #requireConnected(epoch = this.#epoch): void {
    if (this.#phase !== 'connected' || epoch !== this.#epoch)
      throw new Error(`${this.label} is not connected`)
  }

  #transition(phase: UltrixOgpConnectionPhase): void {
    this.#phase = phase
    this.#invalidate()
    this.emit({ type: 'phase', phase, error: null })
  }

  #invalidate(): void {
    this.#snapshot = null
  }

  #buildSnapshot(): UltrixOgpSnapshot {
    const connected = this.#phase === 'connected'
    const routes: OgpCrosspoint[] = []
    if (connected)
      for (const [destination, sources] of [...this.#routes].sort(
        ([left], [right]) => left - right,
      ))
        sources.forEach((source, index) => {
          routes.push(Object.freeze({ destination, level: index + 1, source }))
        })
    return Object.freeze({
      phase: this.#phase,
      revision: this.#revision,
      catalogRevision: this.#catalogRevision,
      controlReady: connected,
      takeError: null,
      sources: connected ? this.#sources : EMPTY,
      destinations: connected ? this.#destinations : EMPTY,
      levels: connected ? this.#levels : EMPTY,
      routes: Object.freeze(routes),
      subscriptions: connected ? Object.freeze(['simulated-router']) : EMPTY,
      multiSetEnabled: connected && this.#multiSetEnabled,
      lastError: null,
      ...(this.#reportsSize
        ? {
            detectedSourceCount: connected ? this.sourceCount : null,
            detectedDestinationCount: connected ? this.destinationCount : null,
            sourceCount: connected ? this.sourceCount : null,
            destinationCount: connected ? this.destinationCount : null,
          }
        : {}),
    })
  }
}

/**
 * Quartz also locks destinations and recalls system salvos 1–32. A lock refuses
 * takes to that destination until it is unlocked. A new controller's salvos
 * are empty, so a recall changes no routes until a salvo is stored, through the
 * AN65 section 3.11 messages a real Quartz answers (see quartz-salvos.ts).
 */
export class SimulatedQuartzRouterClient extends SimulatedMultiLevelRouterClient {
  readonly #locks = new Map<number, number>()
  readonly #salvos = new QuartzSalvoMemory({
    sources: this.sourceCount,
    destinations: this.destinationCount,
    levels: this.levelCount,
  })
  /** Test hook: answer `.E` to the message that starts with this, as a Quartz without queue salvos does. */
  refuseSalvoMessage: string | null = null

  /** Every salvo message the simulated Quartz was sent, in order, without its CR. */
  readonly salvoMessages: string[] = []

  destinationLocks(): ReadonlyMap<number, number> {
    return this.connected ? new Map(this.#locks) : new Map()
  }

  setDestinationLock(destination: number, locked: boolean, signal?: AbortSignal): Promise<void> {
    try {
      assertAddress(destination, this.destinationCount, 'destination')
    } catch (error) {
      return Promise.reject(error as Error)
    }
    return this.command(() => {
      this.#locks.set(destination, locked ? QUARTZ_LOCKED : 0)
      this.emit({ type: 'locks' })
    }, signal)
  }

  recallSalvo(salvo: number, signal?: AbortSignal): Promise<void> {
    try {
      assertAddress(salvo, 32, 'Quartz salvo')
    } catch (error) {
      return Promise.reject(error as Error)
    }
    // Fires what the salvo holds; a locked destination keeps its source, as a take to it would.
    return this.command(() => {
      for (const { destination, level, source } of this.#salvos.contents(salvo)) {
        if ((this.#locks.get(destination) ?? 0) !== 0) continue
        this.applyRoute(destination, level, source)
      }
    }, signal)
  }

  /**
   * Stores a salvo with the same messages, in the same order, as the Quartz client sends, each
   * answered as AN65 documents. A refusal says which message and why, as the client does.
   */
  storeSalvo(
    salvo: number,
    crosspoints: readonly QuartzSalvoCrosspoint[],
    signal?: AbortSignal,
  ): Promise<void> {
    let steps: ReturnType<typeof quartzSalvoStoreSteps>
    try {
      steps = quartzSalvoStoreSteps(salvo, crosspoints, this.levelCount)
    } catch (error) {
      return Promise.reject(error as Error)
    }
    return this.command(() => {
      steps.forEach((step, index) => {
        const message = step.command.trim()
        this.salvoMessages.push(message)
        const reply =
          this.refuseSalvoMessage !== null && message.startsWith(this.refuseSalvoMessage)
            ? '.E'
            : this.#salvos.reply(message)
        if (quartzSalvoReply(step, reply) !== true && step.optional !== true)
          throw new Error(quartzSalvoRefused(salvo, steps, index))
      })
    }, signal)
  }

  protected override checkWritable(destination: number): void {
    if ((this.#locks.get(destination) ?? 0) !== 0)
      throw new Error(
        `Quartz rejected the take: destination ${String(destination)} is locked`,
      )
  }
}

export function createSimulatedMultiLevelClient(
  definition: MultiLevelRouterConnectionDefinition,
  options: SimulatedRouterOptions = {},
): MultiLevelRouterManagedClient {
  return definition.type === 'evertz-quartz'
    ? new SimulatedQuartzRouterClient(definition, options)
    : new SimulatedMultiLevelRouterClient(definition, options)
}

function labels(prefix: string, count: number): readonly OgpRouterLabel[] {
  return Object.freeze(
    Array.from({ length: count }, (_, index) =>
      Object.freeze({
        address: index + 1,
        label: `${prefix} ${String(index + 1)}`,
        description: null,
      }),
    ),
  )
}
