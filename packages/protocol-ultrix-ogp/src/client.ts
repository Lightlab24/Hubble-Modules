import net, { type Socket } from 'node:net'
import type {
  OgpNameCatalogSnapshot,
  UltrixOgpClientEvent,
  UltrixOgpClientOptions,
  UltrixOgpConnectionPhase,
  UltrixOgpSnapshot,
} from './client-types.js'
import {
  controlReadyValue,
  errorMessage,
  immutableCrosspoint,
  objectValue,
  positiveInteger,
  referenceKey,
  routeKey,
  sortedLabels,
  sortedLevels,
  sortedRoutes,
  takeErrorValue,
} from './client-values.js'
import { UltrixOgpRequests, type RouteConfirmation } from './requests.js'
import { performSetCrosspoint } from './route-write.js'
export type * from './client-types.js'

import {
  decodeOgpFrame,
  encodeHandshake,
  encodeSubscriptionRequest,
  encodeValueRequest,
  isImplicitHandshakeSuccess,
  type OgpMessage,
  type OgpValuePayload,
} from './messages.js'
import { OgpNetstringDecoder } from './netstring-codec.js'
import {
  CONTROL_READY_OID,
  DEFAULT_OGP_PANEL_ID,
  ROUTE_STATUS_OID,
  ROUTE_SUBSCRIPTION_OID,
  TAKE_ERROR_OID,
  parseCatalog,
  parseDestinationStatus,
  parseLevels,
  parseRouteValue,
  validateDeviceParameterDescriptors,
  type OgpCrosspoint,
  type OgpLevel,
  type OgpRouteLimits,
  type OgpRouterLabel,
} from './ultrix-parameters.js'

const REQUIRED_SUBSCRIPTIONS = Object.freeze([
  ROUTE_SUBSCRIPTION_OID,
  CONTROL_READY_OID,
  TAKE_ERROR_OID,
])

/**
 * Route writes awaiting the router's confirmation at once. Each is one small message; the limit
 * keeps a salvo of hundreds from landing on the router as one burst.
 */
export const MAX_ROUTE_WRITES_IN_FLIGHT = 32

/** How long a name the router was just given is shown over an OGP list that still has the old one. */
export const EXPECTED_NAME_HOLD_MS = 60_000

/** With nothing received for this long, a connected router is asked for one value. */
export const LIVENESS_IDLE_MS = 3_000
/** With nothing received this long after that, the connection is failed. */
export const LIVENESS_TIMEOUT_MS = 4_000

export class UltrixOgpClient {
  private readonly requests: UltrixOgpRequests
  private readonly options: UltrixOgpClientOptions
  private readonly configuredSourceLimit: number | null
  private readonly configuredDestinationLimit: number | null
  /** The setting until the router's lists are read, then never more than the router has. */
  private limits: OgpRouteLimits
  private detectedSourceCount: number | null = null
  private detectedDestinationCount: number | null = null
  private readonly panelId: number
  private readonly socketFactory: () => Socket
  private readonly listeners = new Set<(event: UltrixOgpClientEvent) => void>()
  private readonly decoder = new OgpNetstringDecoder()
  private readonly sources = new Map<number, OgpRouterLabel>()
  private readonly destinations = new Map<number, OgpRouterLabel>()
  private readonly routes = new Map<string, OgpCrosspoint>()
  private readonly bufferedSubscriptionRoutes = new Map<string, OgpCrosspoint>()
  private bufferedSubscriptionControlReady: boolean | null = null
  private bufferedSubscriptionTakeError: string | null = null
  private socket: Socket | null = null
  private connectionGeneration = 0
  private phase: UltrixOgpConnectionPhase = 'disconnected'
  private revision = 0
  private catalogRevision = 0
  private controlReady = false
  private takeError: string | null = null
  private levelCatalog: readonly OgpLevel[] = Object.freeze([])
  private subscriptions: readonly string[] = Object.freeze([])
  private multiSetEnabled = false
  private lastError: string | null = null
  private connectPromise: Promise<void> | null = null
  private connectResolve: (() => void) | null = null
  private connectReject: ((error: Error) => void) | null = null
  private connectTimer: NodeJS.Timeout | null = null
  private subscriptionRequested = false
  private synchronizationStarted = false
  private bufferSubscriptionRoutes = false
  // Route writes to one destination go in order, each after the last was confirmed, so a
  // confirmation is never read against another write's source. Writes to different destinations
  // are on the wire together, up to MAX_ROUTE_WRITES_IN_FLIGHT; the rest wait their turn.
  private lastReceivedAt = 0
  private livenessProbeAt: number | null = null
  private livenessProven = false
  private livenessTimer: ReturnType<typeof setInterval> | null = null
  private readonly expectedNames = new Map<
    string,
    {
      readonly kind: 'source' | 'destination'
      readonly address: number
      readonly name: string
      readonly until: number
    }
  >()
  private readonly routeWriteTails = new Map<number, Promise<void>>()
  private routeWritesInFlight = 0
  private readonly routeWriteWaiters: (() => void)[] = []

  public constructor(options: UltrixOgpClientOptions) {
    if (options.host.trim().length === 0) throw new Error('host must not be empty')
    positiveInteger(options.port, 'port', 65_535)
    positiveInteger(options.levels, 'levels', 256)
    this.configuredSourceLimit = options.sourceLimit ?? null
    this.configuredDestinationLimit = options.destinationLimit ?? null
    if (this.configuredSourceLimit !== null) {
      positiveInteger(this.configuredSourceLimit, 'sourceLimit', 65_536)
    }
    if (this.configuredDestinationLimit !== null) {
      positiveInteger(this.configuredDestinationLimit, 'destinationLimit', 65_536)
    }
    positiveInteger(options.requestTimeoutMs, 'requestTimeoutMs', 120_000)
    if (options.connectTimeoutMs !== undefined) {
      positiveInteger(options.connectTimeoutMs, 'connectTimeoutMs', 120_000)
    }
    this.panelId = positiveInteger(options.panelId ?? DEFAULT_OGP_PANEL_ID, 'panelId', 65_535)
    this.requests = new UltrixOgpRequests(options.requestTimeoutMs, {
      generation: () => this.connectionGeneration,
      requireActiveConnection: () => this.requireActiveConnection(),
      assertGeneration: (value) => this.assertGeneration(value),
      write: (bytes) => this.write(bytes),
    })
    this.options = Object.freeze({ ...options })
    this.limits = Object.freeze({
      levels: options.levels,
      sourceLimit: this.configuredSourceLimit ?? 65_536,
      destinationLimit: this.configuredDestinationLimit ?? 65_536,
    })
    this.socketFactory = options.socketFactory ?? (() => new net.Socket())
  }

  public connect(): Promise<void> {
    if (this.phase === 'connected') return Promise.resolve()
    if (this.connectPromise !== null) return this.connectPromise

    const generation = ++this.connectionGeneration
    this.lastError = null
    this.subscriptionRequested = false
    this.synchronizationStarted = false
    this.bufferSubscriptionRoutes = false
    this.clearBufferedSubscriptionDeltas()
    this.decoder.reset()
    this.transition('connecting', null)
    const promise = new Promise<void>((resolve, reject) => {
      this.connectResolve = resolve
      this.connectReject = reject
    })
    this.connectPromise = promise

    let socket: Socket
    try {
      socket = this.socketFactory()
      this.socket = socket
      this.bindSocket(socket)
      socket.connect({ host: this.options.host, port: this.options.port })
    } catch (error) {
      this.failConnection(new Error(`Unable to start OGP connection: ${errorMessage(error)}`))
      return promise
    }

    const timeoutMs =
      this.options.connectTimeoutMs ?? Math.max(10_000, this.options.requestTimeoutMs * 4)
    this.connectTimer = setTimeout(() => {
      if (generation !== this.connectionGeneration) return
      this.failConnection(new Error('Ultrix OGP connection timed out during synchronization'))
    }, timeoutMs)
    return promise
  }

  public disconnect(): void {
    const socket = this.socket
    this.socket = null
    if (socket !== null) {
      socket.removeAllListeners()
      socket.destroy()
    }
    this.finishDisconnected(null)
  }

  /**
   * Reads both name lists whole. One request returns every source or destination the router has,
   * so the lists also say how large the router is. A request for one entry past the end is never
   * answered, which is why the size cannot be found by asking entry by entry.
   */
  public async refreshNames(): Promise<void> {
    this.requireActiveConnection()
    const generation = this.connectionGeneration
    const sourcesReference = Object.freeze({ oid: 'params.basicsources' })
    const destinationsReference = Object.freeze({ oid: 'params.basicdests' })
    const values = await this.requests.requestValues([sourcesReference, destinationsReference])
    this.assertGeneration(generation)
    const sourcesPayload = values.get(referenceKey(sourcesReference))
    if (sourcesPayload === undefined) throw new Error('Missing OGP source catalog response')
    const destinationsPayload = values.get(referenceKey(destinationsReference))
    if (destinationsPayload === undefined) {
      throw new Error('Missing OGP destination catalog response')
    }
    const sources = parseCatalog(
      'params.basicsources',
      sourcesPayload.value,
      this.configuredSourceLimit,
    )
    const destinations = parseCatalog(
      'params.basicdests',
      destinationsPayload.value,
      this.configuredDestinationLimit,
    )
    if (sources.labels.length === 0) throw new Error('Ultrix OGP router lists no sources')
    if (destinations.labels.length === 0) {
      throw new Error('Ultrix OGP router lists no destinations')
    }
    const resized =
      sources.labels.length !== this.limits.sourceLimit ||
      destinations.labels.length !== this.limits.destinationLimit
    this.detectedSourceCount = sources.detected
    this.detectedDestinationCount = destinations.detected
    this.limits = Object.freeze({
      levels: this.options.levels,
      sourceLimit: sources.labels.length,
      destinationLimit: destinations.labels.length,
    })
    this.sources.clear()
    this.destinations.clear()
    for (const label of sources.labels) this.sources.set(label.address, label)
    for (const label of destinations.labels) this.destinations.set(label.address, label)
    this.applyExpectedNames(true)
    this.catalogRevision += 1
    if (resized) this.dropRoutesOutsideLimits()
    this.emit({ type: 'names', names: this.nameSnapshot() })
    // The router changed size while connected: read the routes of any destination it gained.
    if (resized && this.phase === 'connected') await this.refreshRoutes()
  }

  /**
   * Names the router has just been given by another way (a rename through its database). Its OGP
   * lists show a rename about 10 seconds after it took it (measured on an Ultrix, December 14,
   * 2026), so they are shown at once and kept over what a refresh reads until the router's own
   * list has them, or `holdMs` has passed and the router's word stands again.
   */
  public expectNames(
    names: readonly {
      readonly kind: 'source' | 'destination'
      readonly address: number
      readonly name: string
    }[],
    holdMs = EXPECTED_NAME_HOLD_MS,
  ): void {
    const until = Date.now() + holdMs
    for (const { kind, address, name } of names)
      this.expectedNames.set(`${kind}:${String(address)}`, { kind, address, name, until })
    if (this.applyExpectedNames(false)) {
      this.catalogRevision += 1
      this.emit({ type: 'names', names: this.nameSnapshot() })
    }
  }

  /**
   * Puts each expected name over the router's until the router has it. `fromRouter` when the
   * lists were just read from the router: only then does a matching name mean the router has it.
   * Says whether any name changed.
   */
  private applyExpectedNames(fromRouter: boolean): boolean {
    let changed = false
    const now = Date.now()
    for (const [key, expected] of this.expectedNames) {
      const labels = expected.kind === 'source' ? this.sources : this.destinations
      const held = labels.get(expected.address)
      // The router has the name now, has no such row, or was given long enough: its word stands.
      if (held === undefined || now > expected.until || (fromRouter && held.label === expected.name)) {
        this.expectedNames.delete(key)
        continue
      }
      if (held.label === expected.name) continue
      labels.set(expected.address, Object.freeze({ ...held, label: expected.name }))
      changed = true
    }
    return changed
  }

  /** Reads every destination's routes in one request. The reply is applied as it arrives. */
  public async refreshRoutes(): Promise<void> {
    this.requireActiveConnection()
    const generation = this.connectionGeneration
    const reference = Object.freeze({ oid: ROUTE_STATUS_OID })
    const values = await this.requests.requestValues([reference])
    this.assertGeneration(generation)
    const payload = values.get(referenceKey(reference))
    if (payload === undefined) throw new Error('Missing OGP destination status response')
    if (!Array.isArray(payload.value)) {
      throw new Error('OGP destination status must be an array')
    }
  }

  public async readDestination(
    destination: number,
    levels?: readonly number[],
  ): Promise<readonly OgpCrosspoint[]> {
    this.validateDestination(destination)
    const selectedLevels = this.validateLevels(levels)
    this.requireActiveConnection()
    const generation = this.connectionGeneration
    // The answer is applied as it arrives. Applied again here, it would undo a newer route.
    const crosspoints = await this.requestDestination(destination)
    this.assertGeneration(generation)
    const selected = new Set(selectedLevels)
    return Object.freeze(crosspoints.filter((entry) => selected.has(entry.level)))
  }

  private async requestDestination(
    destination: number,
    confirms: RouteConfirmation | null = null,
  ): Promise<readonly OgpCrosspoint[]> {
    const generation = this.connectionGeneration
    const reference = Object.freeze({
      oid: ROUTE_STATUS_OID,
      element: true as const,
      index: destination - 1,
    })
    const values = await this.requests.requestValues([reference], confirms)
    this.assertGeneration(generation)
    const payload = values.get(referenceKey(reference))
    if (payload === undefined) throw new Error('Missing OGP destination readback')
    return parseDestinationStatus(destination - 1, payload.value, this.limits)
  }

  public async setCrosspoint(input: {
    readonly source: number
    readonly destination: number
    readonly levels?: readonly number[]
  }): Promise<void> {
    this.validateSource(input.source)
    this.validateDestination(input.destination)
    const levels = this.validateLevels(input.levels)
    this.requireConnected()
    const generation = this.connectionGeneration
    const destination = input.destination
    const previous = this.routeWriteTails.get(destination) ?? Promise.resolve()
    const task = previous.then(async () => {
      await this.acquireRouteWrite()
      try {
        this.assertGeneration(generation)
        await performSetCrosspoint(
          {
            controlReady: this.controlReady,
            multiSetEnabled: this.multiSetEnabled,
            panelId: this.panelId,
            routes: this.routes,
            requests: this.requests,
            requireConnected: () => this.requireConnected(),
            write: (bytes) => this.write(bytes),
            assertGeneration: (value) => this.assertGeneration(value),
            requestDestination: (target, confirms) => this.requestDestination(target, confirms),
            readDestination: (target, levels) => this.readDestination(target, levels),
          },
          { source: input.source, destination, levels },
          generation,
        )
      } finally {
        this.releaseRouteWrite()
      }
    })
    const settled = task.then(
      () => undefined,
      () => undefined,
    )
    this.routeWriteTails.set(destination, settled)
    void settled.then(() => {
      if (this.routeWriteTails.get(destination) === settled)
        this.routeWriteTails.delete(destination)
    })
    await task
  }

  public snapshot(): UltrixOgpSnapshot {
    return Object.freeze({
      phase: this.phase,
      revision: this.revision,
      catalogRevision: this.catalogRevision,
      controlReady: this.controlReady,
      takeError: this.takeError,
      sources: sortedLabels(this.sources),
      destinations: sortedLabels(this.destinations),
      levels: sortedLevels(this.levelCatalog),
      routes: sortedRoutes(this.routes),
      subscriptions: Object.freeze([...this.subscriptions]),
      multiSetEnabled: this.multiSetEnabled,
      lastError: this.lastError,
      detectedSourceCount: this.detectedSourceCount,
      detectedDestinationCount: this.detectedDestinationCount,
      sourceCount: this.detectedSourceCount === null ? null : this.limits.sourceLimit,
      destinationCount:
        this.detectedDestinationCount === null ? null : this.limits.destinationLimit,
    })
  }

  public subscribe(listener: (event: UltrixOgpClientEvent) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private bindSocket(socket: Socket): void {
    socket.setNoDelay(true)
    socket.setKeepAlive(true)
    socket.on('connect', () => {
      if (socket !== this.socket) return
      this.transition('handshaking', null)
      this.write(
        encodeHandshake({
          trusted: true,
          detail: 'minimal',
          subscriptions: true,
          build: 'Hubble Ross Ultrix OGP',
        }),
      )
    })
    socket.on('data', (chunk: Buffer) => {
      if (socket !== this.socket) return
      // Anything from the router says it is there.
      this.lastReceivedAt = Date.now()
      if (this.livenessProbeAt !== null) this.livenessProven = true
      this.livenessProbeAt = null
      try {
        for (const frame of this.decoder.push(chunk)) {
          if (socket !== this.socket) break
          const decoded = decodeOgpFrame(frame)
          if (decoded.kind === 'keepalive' || decoded.kind === 'unknown') continue
          this.handleMessage(decoded.message)
        }
      } catch (error) {
        this.failConnection(
          new Error(`Invalid Ultrix OGP stream: ${errorMessage(error)}`),
          'invalid-stream',
        )
      }
    })
    socket.on('error', (error) => {
      if (socket !== this.socket) return
      this.failConnection(new Error(`Ultrix OGP socket error: ${error.message}`))
    })
    socket.on('close', () => {
      if (socket !== this.socket) return
      this.socket = null
      this.finishDisconnected(
        this.phase === 'disconnected' ? this.lastError : 'Ultrix OGP socket closed',
      )
    })
  }

  private handleMessage(message: OgpMessage): void {
    if (message.type === 'handshake') {
      const payload = objectValue(message.payload, 'OGP handshake payload')
      if (payload.disconnect === true) {
        const reason =
          typeof payload.reason === 'string'
            ? payload.reason
                .replace(/\p{Cc}/gu, ' ')
                .trim()
                .slice(0, 160)
            : 'no reason supplied'
        this.failConnection(
          new Error(
            `Ultrix OGP router refused the connection (${reason}). Check other active OGP clients and the router's session settings.`,
          ),
          'handshake-rejected',
        )
      }
      return
    }
    if (message.type === 'device') {
      this.handleDevice(message)
      return
    }
    if (message.type === 'value') {
      this.handleValuePayload(
        message.payload,
        false,
        message.slot !== undefined && message.slot !== 0,
      )
      return
    }
    if (message.type === 'multi-value') {
      if (!Array.isArray(message.payload)) {
        throw new Error('OGP multi-value payload must be an array')
      }
      const crosspoints = message.payload.flatMap(
        (payload) =>
          this.handleValuePayload(
            payload,
            true,
            message.slot !== undefined && message.slot !== 0,
          ) ?? [],
      )
      this.applyOrBufferCrosspoints(
        crosspoints,
        message.slot !== undefined && message.slot !== 0,
      )
      return
    }
    if (message.type === 'error') {
      const payload =
        typeof message.payload === 'object' && message.payload !== null
          ? JSON.stringify(message.payload)
          : String(message.payload)
      this.emit({
        type: 'protocol-error',
        code: 'device-error',
        message: payload,
      })
      return
    }
    if (message.type === 'restart') {
      this.failConnection(new Error('Ultrix OGP device restarted'), 'device-restart')
    }
  }

  private handleDevice(message: OgpMessage): void {
    if (this.phase === 'handshaking') {
      if (!isImplicitHandshakeSuccess(message)) {
        throw new Error('Ultrix OGP handshake did not return a device document')
      }
      this.transition('synchronizing', null)
      if (!this.subscriptionRequested) {
        this.subscriptionRequested = true
        this.write(encodeSubscriptionRequest(REQUIRED_SUBSCRIPTIONS))
      }
      return
    }
    if (this.phase !== 'synchronizing' && this.phase !== 'connected') return
    const payload = objectValue(message.payload, 'OGP device payload')
    if (payload.detail !== 'subscription') return
    const subscriptions = payload.subscription
    if (
      !Array.isArray(subscriptions) ||
      subscriptions.some((entry) => typeof entry !== 'string')
    ) {
      throw new Error('OGP subscription device is missing its subscription list')
    }
    const subscriptionSet = new Set(subscriptions as string[])
    if (
      !(subscriptionSet.has(ROUTE_SUBSCRIPTION_OID) || subscriptionSet.has(ROUTE_STATUS_OID)) ||
      !subscriptionSet.has(CONTROL_READY_OID) ||
      !subscriptionSet.has(TAKE_ERROR_OID)
    ) {
      throw new Error('OGP device did not accept all required route subscriptions')
    }
    this.subscriptions = Object.freeze([...(subscriptions as string[])])
    const validated = validateDeviceParameterDescriptors(payload.params)
    this.multiSetEnabled =
      typeof payload['multi-set-enabled'] === 'boolean'
        ? payload['multi-set-enabled']
        : (validated.multiSetEnabled ?? true)
    this.setControlReady(validated.controlReady)
    this.setTakeError(validated.takeError)
    for (let index = 0; index < validated.statusRows.length; index += 1) {
      this.applyCrosspoints(
        parseDestinationStatus(index, validated.statusRows[index], this.limits),
      )
    }
    if (!this.synchronizationStarted) {
      this.synchronizationStarted = true
      const generation = this.connectionGeneration
      void this.synchronize(generation).catch((error: unknown) => {
        // A refresh may already have opened a replacement socket before this rejection runs.
        if (generation !== this.connectionGeneration) return
        this.failConnection(
          new Error(`Ultrix OGP synchronization failed: ${errorMessage(error)}`),
          'synchronization-failed',
        )
      })
    }
  }

  private async synchronize(generation: number): Promise<void> {
    this.bufferSubscriptionRoutes = true
    this.clearBufferedSubscriptionDeltas()
    try {
      await this.refreshNames()
      this.assertGeneration(generation)
      const levelsReference = Object.freeze({ oid: 'params.levels' })
      const levelValues = await this.requests.requestValues([levelsReference])
      this.assertGeneration(generation)
      const levelsPayload = levelValues.get(referenceKey(levelsReference))
      if (levelsPayload === undefined) throw new Error('Missing OGP level catalog response')
      this.levelCatalog = parseLevels(levelsPayload.value, this.options.levels)
      this.emit({ type: 'levels', levels: sortedLevels(this.levelCatalog) })
      await this.refreshRoutes()
      this.assertGeneration(generation)
      const controlReference = Object.freeze({ oid: CONTROL_READY_OID })
      const takeErrorReference = Object.freeze({ oid: TAKE_ERROR_OID })
      const statusValues = await this.requests.requestValues([
        controlReference,
        takeErrorReference,
      ])
      this.assertGeneration(generation)
      const control = statusValues.get(referenceKey(controlReference))
      const takeError = statusValues.get(referenceKey(takeErrorReference))
      if (control === undefined || takeError === undefined) {
        throw new Error('Missing OGP control status response')
      }
      this.setControlReady(control.value)
      this.setTakeError(takeError.value)
      this.bufferSubscriptionRoutes = false
      this.replayBufferedSubscriptionDeltas()
    } catch (error) {
      if (generation === this.connectionGeneration) {
        this.bufferSubscriptionRoutes = false
        this.clearBufferedSubscriptionDeltas()
      }
      throw error
    }
    this.transition('connected', null)
    this.clearConnectTimer()
    this.startLiveness()
    const resolve = this.connectResolve
    this.connectResolve = null
    this.connectReject = null
    this.connectPromise = null
    resolve?.()
  }

  private handleValuePayload(
    value: unknown,
    deferRoutes = false,
    subscription = false,
  ): readonly OgpCrosspoint[] | null {
    const payload = objectValue(value, 'OGP value payload') as unknown as OgpValuePayload
    if (typeof payload.oid !== 'string') throw new Error('OGP value payload is missing its OID')
    const confirms = subscription ? null : this.requests.observePendingValue(payload)

    const crosspoints = parseRouteValue(payload, this.limits)
    if (crosspoints !== null) {
      if (!deferRoutes) {
        this.applyOrBufferCrosspoints(
          confirms === null ? crosspoints : this.requests.confirmingRoutes(confirms, crosspoints),
          subscription,
        )
      }
      return crosspoints
    }
    if (payload.oid === CONTROL_READY_OID) {
      this.applyOrBufferControlReady(payload.value, subscription)
      return null
    }
    if (payload.oid === TAKE_ERROR_OID) this.applyOrBufferTakeError(payload.value, subscription)
    return null
  }

  private applyOrBufferCrosspoints(
    crosspoints: readonly OgpCrosspoint[],
    subscription: boolean,
  ): void {
    if (subscription && this.bufferSubscriptionRoutes) {
      for (const crosspoint of crosspoints) {
        this.bufferedSubscriptionRoutes.set(
          routeKey(crosspoint.destination, crosspoint.level),
          immutableCrosspoint(crosspoint),
        )
      }
      return
    }
    this.applyCrosspoints(crosspoints)
  }

  private replayBufferedSubscriptionDeltas(): void {
    const crosspoints = [...this.bufferedSubscriptionRoutes.values()]
    const controlReady = this.bufferedSubscriptionControlReady
    const takeError = this.bufferedSubscriptionTakeError
    this.clearBufferedSubscriptionDeltas()
    this.applyCrosspoints(crosspoints)
    if (controlReady !== null) this.setControlReady(controlReady)
    if (takeError !== null) this.setTakeError(takeError)
  }

  private clearBufferedSubscriptionDeltas(): void {
    this.bufferedSubscriptionRoutes.clear()
    this.bufferedSubscriptionControlReady = null
    this.bufferedSubscriptionTakeError = null
  }

  private applyOrBufferControlReady(value: unknown, subscription: boolean): void {
    const ready = controlReadyValue(value)
    if (subscription && this.bufferSubscriptionRoutes) {
      this.bufferedSubscriptionControlReady = ready
      return
    }
    this.setControlReady(ready)
  }

  private applyOrBufferTakeError(value: unknown, subscription: boolean): void {
    const error = takeErrorValue(value)
    if (subscription && this.bufferSubscriptionRoutes) {
      this.bufferedSubscriptionTakeError = error
      return
    }
    this.setTakeError(error)
  }

  private applyCrosspoints(crosspoints: readonly OgpCrosspoint[]): void {
    if (crosspoints.length === 0) return
    const immutable = crosspoints.map(immutableCrosspoint)
    const changed = immutable.filter((entry) => {
      const previous = this.routes.get(routeKey(entry.destination, entry.level))
      return previous === undefined || previous.source !== entry.source
    })
    const previousRevision = this.revision
    if (changed.length > 0) {
      this.revision += 1
      for (const entry of changed) {
        this.routes.set(routeKey(entry.destination, entry.level), entry)
      }
      if (changed.length === 1) {
        this.emit({
          type: 'route',
          crosspoint: changed[0]!,
          previousRevision,
          revision: this.revision,
        })
      } else {
        this.emit({
          type: 'routes',
          crosspoints: Object.freeze([...changed]),
          previousRevision,
          revision: this.revision,
        })
      }
    }
    for (const entry of immutable) {
      this.requests.observeRouteConfirmation(entry)
      this.emit({
        type: 'route-observation',
        crosspoint: entry,
        revision: this.revision,
      })
    }
  }

  /** A smaller router, or a smaller setting, leaves no route to an address that is gone. */
  private dropRoutesOutsideLimits(): void {
    let changed = false
    for (const [key, route] of this.routes) {
      if (route.destination > this.limits.destinationLimit) {
        this.routes.delete(key)
        changed = true
      } else if (route.source !== null && route.source > this.limits.sourceLimit) {
        this.routes.set(key, immutableCrosspoint({ ...route, source: null }))
        changed = true
      }
    }
    if (!changed) return
    const previousRevision = this.revision
    this.revision += 1
    this.emit({ type: 'routes-reset', previousRevision, revision: this.revision })
  }

  private setControlReady(value: unknown): void {
    const ready = controlReadyValue(value)
    if (ready === this.controlReady) return
    this.controlReady = ready
    this.emit({ type: 'control-ready', ready })
  }

  private setTakeError(value: unknown): void {
    const takeError = takeErrorValue(value)
    if (takeError === this.takeError) return
    this.takeError = takeError
    this.emit({ type: 'take-error', error: takeError })
  }

  private validateSource(source: number): void {
    positiveInteger(source, 'source', this.limits.sourceLimit)
  }

  private validateDestination(destination: number): void {
    positiveInteger(destination, 'destination', this.limits.destinationLimit)
  }

  private validateLevels(levels: readonly number[] | undefined): readonly number[] {
    const selected =
      levels === undefined
        ? Array.from({ length: this.options.levels }, (_, index) => index + 1)
        : [...levels]
    if (selected.length === 0) throw new Error('At least one OGP route level is required')
    const unique = new Set<number>()
    for (const level of selected) {
      positiveInteger(level, 'level', this.options.levels)
      if (unique.has(level)) throw new Error(`Duplicate OGP route level ${String(level)}`)
      unique.add(level)
    }
    return Object.freeze([...unique].sort((left, right) => left - right))
  }

  private nameSnapshot(): OgpNameCatalogSnapshot {
    return Object.freeze({
      revision: this.catalogRevision,
      sources: sortedLabels(this.sources),
      destinations: sortedLabels(this.destinations),
    })
  }

  private requireActiveConnection(): void {
    if (
      this.socket === null ||
      (this.phase !== 'synchronizing' && this.phase !== 'connected')
    ) {
      throw new Error('Ultrix OGP client is not connected')
    }
  }

  private assertGeneration(generation: number): void {
    if (generation !== this.connectionGeneration) {
      throw new Error('Ultrix OGP connection changed; operation cancelled')
    }
  }

  private requireConnected(): void {
    if (this.socket === null || this.phase !== 'connected') {
      throw new Error('Ultrix OGP client is not connected')
    }
  }

  private write(bytes: Buffer): void {
    const socket = this.socket
    if (socket === null || socket.destroyed) throw new Error('Ultrix OGP socket is not open')
    socket.write(bytes)
  }

  private transition(phase: UltrixOgpConnectionPhase, error: string | null): void {
    this.phase = phase
    this.lastError = error
    this.emit({ type: 'phase', phase, error })
  }

  private emit(event: UltrixOgpClientEvent): void {
    for (const listener of [...this.listeners]) listener(event)
  }

  private failConnection(error: Error, code = 'connection-failed'): void {
    this.emit({ type: 'protocol-error', code, message: error.message })
    const socket = this.socket
    this.socket = null
    if (socket !== null) {
      socket.removeAllListeners()
      socket.destroy()
    }
    this.finishDisconnected(error.message, error)
  }

  /**
   * Watches a connected router. A link that goes away without closing (a cable pulled, a switch
   * or the router losing power) sends nothing, and the operating system's own keepalive notices
   * only after hours: the router read Ready for minutes while a Take went nowhere (the owner's
   * report, December 14, 2026). After `livenessIdleMs` with nothing received the client asks the
   * router for one small value; with still nothing `livenessTimeoutMs` after that, the connection
   * is failed, and whoever holds the client reconnects. A link lost before the router's first
   * answer to that question (the first seconds of a connection) is not noticed this way.
   */
  private startLiveness(): void {
    this.stopLiveness()
    const idleMs = this.options.livenessIdleMs ?? LIVENESS_IDLE_MS
    const timeoutMs = this.options.livenessTimeoutMs ?? LIVENESS_TIMEOUT_MS
    this.lastReceivedAt = Date.now()
    this.livenessProbeAt = null
    this.livenessProven = false
    this.livenessTimer = setInterval(
      () => {
        if (this.phase !== 'connected') return
        const now = Date.now()
        if (this.livenessProbeAt !== null) {
          if (now - this.livenessProbeAt < timeoutMs) return
          // Only a router that has answered this question on this connection is failed for not
          // answering it: one that never does is left as it was before, and asked again later.
          if (this.livenessProven) {
            this.failConnection(
              new Error('Ultrix OGP router stopped answering'),
              'router-silent',
            )
            return
          }
          this.livenessProbeAt = null
          this.lastReceivedAt = now
          return
        }
        if (now - this.lastReceivedAt < idleMs) return
        try {
          this.write(encodeValueRequest({ oid: CONTROL_READY_OID }))
          this.livenessProbeAt = now
        } catch (error) {
          this.failConnection(new Error(`Ultrix OGP socket error: ${errorMessage(error)}`))
        }
      },
      Math.max(50, Math.min(1000, Math.floor(Math.min(idleMs, timeoutMs) / 2))),
    )
    this.livenessTimer.unref?.()
  }

  private stopLiveness(): void {
    if (this.livenessTimer !== null) clearInterval(this.livenessTimer)
    this.livenessTimer = null
    this.livenessProbeAt = null
  }

  private finishDisconnected(message: string | null, cause?: Error): void {
    this.connectionGeneration += 1
    this.clearConnectTimer()
    this.stopLiveness()
    const error = cause ?? new Error(message ?? 'Ultrix OGP client disconnected')
    this.requests.rejectAll(error)
    this.bufferSubscriptionRoutes = false
    this.clearBufferedSubscriptionDeltas()
    const reject = this.connectReject
    this.connectResolve = null
    this.connectReject = null
    this.connectPromise = null
    reject?.(error)
    if (this.routes.size > 0) {
      const previousRevision = this.revision
      this.routes.clear()
      this.revision += 1
      this.emit({
        type: 'routes-reset',
        previousRevision,
        revision: this.revision,
      })
    }
    this.controlReady = false
    this.subscriptions = Object.freeze([])
    this.multiSetEnabled = false
    if (this.phase !== 'disconnected' || this.lastError !== message) {
      this.transition('disconnected', message)
    }
  }

  private acquireRouteWrite(): Promise<void> {
    if (this.routeWritesInFlight < MAX_ROUTE_WRITES_IN_FLIGHT) {
      this.routeWritesInFlight += 1
      return Promise.resolve()
    }
    return new Promise<void>((resolve) => {
      this.routeWriteWaiters.push(resolve)
    })
  }

  private releaseRouteWrite(): void {
    // The slot passes straight to the next write waiting, in the order they asked.
    const next = this.routeWriteWaiters.shift()
    if (next === undefined) this.routeWritesInFlight -= 1
    else next()
  }

  private clearConnectTimer(): void {
    if (this.connectTimer !== null) clearTimeout(this.connectTimer)
    this.connectTimer = null
  }
}
