import type {
  VideohubClientEvent,
  VideohubCrosspoint,
  VideohubOutputLock,
  VideohubRouterLabel,
  VideohubSnapshot,
} from '@hubble/protocol-videohub'
import type { SingleLevelRouterManagedClient } from '@hubble/router-runtime/single-level-manager'
import {
  joinedLines,
  type RouterNameChange,
  type RouterNameEntry,
} from '@hubble/router-runtime/router-names'
import type { SingleLevelNamesClient } from '@hubble/router-runtime/single-level-names'
import { setTimeout as delay } from 'node:timers/promises'
import type { AjaKumoConnectionDefinition } from './config.js'
import { emptySnapshot } from './kumo-state.js'
import { KumoHttpError, KumoHttpTransport, boundedRequests } from './kumo-transport.js'
import {
  EVENT_TIMEOUT_MS,
  type JsonObject,
  LOCK_REFRESH_MS,
  address,
  label,
  locked,
  object,
  salvoName,
} from './kumo-values.js'

export class AjaKumoClient implements SingleLevelRouterManagedClient, SingleLevelNamesClient {
  readonly #listeners = new Set<(event: VideohubClientEvent) => void>()
  readonly #transport: KumoHttpTransport
  readonly #routes = new Map<number, number>()
  readonly #locks = new Map<number, VideohubOutputLock>()
  readonly #sourceLines = new Map<number, [string, string]>()
  readonly #destinationLines = new Map<number, [string, string]>()
  readonly #salvoNames = new Map<number, string>()
  readonly #observations = new Map<number, number>()
  #lifetime = new AbortController()
  #state: VideohubSnapshot = emptySnapshot()
  #connectionId: string | null = null
  #lockRefresh: NodeJS.Timeout | null = null

  constructor(private readonly definition: AjaKumoConnectionDefinition) {
    this.#transport = new KumoHttpTransport(definition)
  }

  snapshot(): VideohubSnapshot {
    return this.#state
  }

  salvoCatalog(): readonly VideohubRouterLabel[] {
    return Object.freeze(
      [...this.#salvoNames]
        .sort(([left], [right]) => left - right)
        .map(([address, name]) => Object.freeze({ address, name })),
    )
  }

  subscribe(listener: (event: VideohubClientEvent) => void): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  async connect(): Promise<void> {
    this.disconnect()
    this.#lifetime = new AbortController()
    const signal = this.#lifetime.signal
    this.#phase('connecting', null)
    try {
      if (this.definition.password !== '') {
        const body = new URLSearchParams({
          password_provided: this.definition.password,
        }).toString()
        const response = object(
          await this.#transport.request('/authenticator/login', signal, body),
        )
        if (response.login !== 'success') throw new Error('AJA KUMO authentication failed')
      }
      const session = object(await this.#config({ action: 'connect' }, signal))
      if (
        (typeof session.connectionid !== 'string' &&
          typeof session.connectionid !== 'number') ||
        !/^[0-9]+$/u.test(String(session.connectionid))
      )
        throw new Error('AJA KUMO returned an invalid connection ID')
      this.#connectionId = String(session.connectionid)
      this.#phase('synchronizing', null)
      const sources = address((await this.#get('eParamID_NumberOfSources', signal)).value)
      const destinations = address(
        (await this.#get('eParamID_NumberOfDestinations', signal)).value,
      )
      const product = await this.#get('eParamID_KumoProductID', signal)
      // A KUMO control panel answers the reads above but holds no routes, and refuses every
      // crosspoint read with 406. Say what the address is instead.
      const model = label(product.value_name)
      if (/control panel/iu.test(model) || /\(CP\d*\)/u.test(model))
        throw new Error(
          `${this.definition.host} is a ${model}, not a router. Enter the router's own address.`,
        )
      this.#state = Object.freeze({
        ...this.#state,
        deviceStatus: 'present',
        modelName: label(product.value_name) || 'AJA KUMO',
        detectedSourceCount: sources,
        detectedDestinationCount: destinations,
        sourceCount: Math.min(sources, this.definition.sourceLimit ?? sources),
        destinationCount: Math.min(
          destinations,
          this.definition.destinationLimit ?? destinations,
        ),
      })
      await this.refreshNames()
      await this.refreshRoutes()
      await this.#refreshLocks(signal)
      signal.throwIfAborted()
      this.#phase('connected', null)
      void this.#watchEvents(signal)
      this.#scheduleLockRefresh(signal)
    } catch (error) {
      if (!signal.aborted) this.#fail(error)
      throw error
    }
  }

  disconnect(): void {
    const wasDisconnected = this.#state.phase === 'disconnected'
    this.#lifetime.abort()
    if (this.#lockRefresh !== null) clearTimeout(this.#lockRefresh)
    this.#lockRefresh = null
    this.#connectionId = null
    this.#transport.clear()
    this.#routes.clear()
    this.#locks.clear()
    this.#observations.clear()
    this.#sourceLines.clear()
    this.#destinationLines.clear()
    this.#salvoNames.clear()
    this.#state = emptySnapshot(this.#state.confirmedOperationSequence)
    if (!wasDisconnected) this.#phase('disconnected', null)
  }

  async refreshNames(): Promise<void> {
    const signal = this.#signal()
    const requests: (() => Promise<void>)[] = []
    let degraded = false
    for (const kind of ['Source', 'Destination'] as const) {
      const count = kind === 'Source' ? this.#state.sourceCount : this.#state.destinationCount
      const lines = kind === 'Source' ? this.#sourceLines : this.#destinationLines
      for (let number = 1; number <= (count ?? 0); number += 1) {
        requests.push(async () => {
          const line = async (part: 1 | 2): Promise<string> => {
            try {
              const result = await this.#get(
                `eParamID_XPT_${kind}${String(number)}_Line_${String(part)}`,
                signal,
              )
              return label(result.value)
            } catch (error) {
              signal.throwIfAborted()
              if (!unreadableName(error)) throw error
              degraded = true
              return ''
            }
          }
          const first = await line(1)
          lines.set(number, [first, await line(2)])
        })
      }
    }
    for (let number = 1; number <= 8; number += 1) {
      requests.push(async () => {
        try {
          const result = await this.#get(`eParamID_Salvo${String(number)}`, signal)
          this.#salvoNames.set(number, salvoName(result.value))
        } catch (error) {
          signal.throwIfAborted()
          if (!unreadableName(error)) throw error
          this.#salvoNames.set(number, '')
        }
      })
    }
    await boundedRequests(requests)
    signal.throwIfAborted()
    this.#publishNames(degraded)
  }

  /** Each port's Line 1 and Line 2 as the KUMO keeps them, and the name Hubble joins from them. */
  nameEntries(): {
    readonly sources: readonly RouterNameEntry[]
    readonly destinations: readonly RouterNameEntry[]
  } | null {
    if (this.#state.phase !== 'connected') return null
    const entries = (lines: Map<number, [string, string]>): RouterNameEntry[] =>
      [...lines]
        .sort(([left], [right]) => left - right)
        .map(([address, [line1, line2]]) => ({
          address,
          name: joinedLines(line1, line2),
          description: '',
          line1,
          line2,
        }))
    return {
      sources: entries(this.#sourceLines),
      destinations: entries(this.#destinationLines),
    }
  }

  /**
   * Sets each changed line the way the KUMO's own web page does, then reads it back: a line the
   * router kept differently is a failure. Names already written stay, and keys and lists take
   * them at once. Not yet tried on a KUMO: only on the simulator.
   */
  async writeNames(changes: readonly RouterNameChange[], cancellation?: AbortSignal): Promise<void> {
    this.#assertConnected()
    const lifetime = this.#signal()
    const signal =
      cancellation === undefined ? lifetime : AbortSignal.any([lifetime, cancellation])
    try {
      for (const change of changes) {
        const kind = change.kind === 'source' ? 'Source' : 'Destination'
        const count =
          change.kind === 'source' ? this.#state.sourceCount : this.#state.destinationCount
        address(change.address, count ?? 0)
        const lines = change.kind === 'source' ? this.#sourceLines : this.#destinationLines
        for (const [part, value] of [
          [1, change.line1],
          [2, change.line2],
        ] as const) {
          if (value === undefined) continue
          const paramid = `eParamID_XPT_${kind}${String(change.address)}_Line_${String(part)}`
          const where = `Line ${String(part)} of ${kind} ${String(change.address)}`
          try {
            await this.#config({ action: 'set', paramid, value: value.trim() }, signal)
          } catch (error) {
            signal.throwIfAborted()
            throw new Error(`The KUMO refused ${where}: ${kumoReason(error)}`, { cause: error })
          }
          const kept = label((await this.#get(paramid, signal)).value)
          const current = lines.get(change.address) ?? ['', '']
          lines.set(change.address, part === 1 ? [kept, current[1]] : [current[0], kept])
          if (kept !== value.trim())
            throw new Error(`The KUMO kept ${where} as ${kept === '' ? 'empty' : `"${kept}"`}`)
        }
      }
    } finally {
      if (!lifetime.aborted) this.#publishNames(this.#state.labelsDegraded)
    }
  }

  async refreshRoutes(): Promise<void> {
    const signal = this.#signal()
    await boundedRequests(
      Array.from({ length: this.#state.destinationCount ?? 0 }, (_, index) => async () => {
        await this.#readDestination(index + 1, signal)
      }),
    )
  }

  async readDestination(destination: number): Promise<VideohubCrosspoint> {
    this.#assertConnected()
    address(destination, this.#state.destinationCount ?? 0)
    return this.#readDestination(destination, this.#signal())
  }

  async setCrosspoint(crosspoint: VideohubCrosspoint): Promise<void> {
    this.#assertConnected()
    address(crosspoint.source, this.#state.sourceCount ?? 0)
    address(crosspoint.destination, this.#state.destinationCount ?? 0)
    const signal = this.#signal()
    // Read locks immediately before writing: firmware does not reliably emit lock events.
    const lock = await this.#readLock(crosspoint.destination, signal)
    if (lock?.state === 'locked') throw new Error('AJA KUMO output is locked')
    await this.#config(
      {
        action: 'set',
        paramid: `eParamID_XPT_Destination${String(crosspoint.destination)}_Status`,
        value: String(crosspoint.source),
      },
      signal,
    )
    const confirmed = await this.#readDestination(crosspoint.destination, signal)
    signal.throwIfAborted()
    if (confirmed.source !== crosspoint.source)
      throw new Error('AJA KUMO route was not confirmed')
    this.#state = Object.freeze({
      ...this.#state,
      confirmedOperationSequence: this.#state.confirmedOperationSequence + 1,
    })
  }

  async recallSalvo(salvo: number, cancellation?: AbortSignal): Promise<void> {
    this.#assertConnected()
    if (!Number.isInteger(salvo) || salvo < 1 || salvo > 8) {
      throw new RangeError('AJA KUMO salvo must be an integer from 1 to 8')
    }
    const lifetime = this.#signal()
    const signal =
      cancellation === undefined ? lifetime : AbortSignal.any([lifetime, cancellation])
    const result = object(
      await this.#config(
        {
          action: 'set',
          paramid: 'eParamID_TakeSalvo',
          value: String(salvo),
        },
        signal,
      ),
    )
    if (result.value !== salvo && result.value !== String(salvo)) {
      throw new Error('AJA KUMO salvo recall was not acknowledged')
    }
    // Acknowledgement confirms the recall request, not that every output switched.
    // Read the actual routes, including any outputs the router kept locked.
    await boundedRequests(
      Array.from({ length: this.#state.destinationCount ?? 0 }, (_, index) => async () => {
        await this.#readDestination(index + 1, signal)
      }),
    )
    signal.throwIfAborted()
  }

  async #readDestination(
    destination: number,
    signal: AbortSignal,
  ): Promise<VideohubCrosspoint> {
    const observation = this.#observations.get(destination) ?? 0
    const result = await this.#get(
      `eParamID_XPT_Destination${String(destination)}_Status`,
      signal,
    )
    const source = address(result.value, this.#state.detectedSourceCount ?? 0)
    // An event received while this read was in flight is newer than that read's baseline.
    if ((this.#observations.get(destination) ?? 0) === observation)
      this.#route(destination, source)
    return Object.freeze({ destination, source: this.#routes.get(destination) ?? source })
  }

  async #readLock(
    destination: number,
    signal: AbortSignal,
  ): Promise<VideohubOutputLock | null> {
    try {
      const result = await this.#get(
        `eParamID_XPT_Destination${String(destination)}_Locked`,
        signal,
      )
      const lock = Object.freeze({
        destination,
        state: locked(result.value) ? 'locked' : 'unlocked',
      } as const)
      this.#locks.set(destination, lock)
      this.#state = Object.freeze({
        ...this.#state,
        locks: Object.freeze([...this.#locks.values()]),
      })
      this.#emit({ type: 'lock', lock })
      return lock
    } catch (error) {
      if (error instanceof KumoHttpError && error.status === 404) return null
      throw error
    }
  }

  async #refreshLocks(signal: AbortSignal): Promise<void> {
    await boundedRequests(
      Array.from({ length: this.#state.destinationCount ?? 0 }, (_, index) => async () => {
        await this.#readLock(index + 1, signal)
      }),
    )
  }

  #scheduleLockRefresh(signal: AbortSignal): void {
    if (signal.aborted) return
    this.#lockRefresh = setTimeout(() => {
      this.#lockRefresh = null
      void this.#refreshLocks(signal).then(
        () => {
          this.#scheduleLockRefresh(signal)
        },
        (error: unknown) => {
          if (!signal.aborted) this.#fail(error)
        },
      )
    }, LOCK_REFRESH_MS)
    this.#lockRefresh.unref()
  }

  async #watchEvents(signal: AbortSignal): Promise<void> {
    try {
      while (!signal.aborted) {
        const events = await this.#config(
          {
            action: 'wait_for_config_events',
            connectionid: this.#connectionId ?? '',
          },
          signal,
          EVENT_TIMEOUT_MS,
        )
        if (!Array.isArray(events))
          throw new Error('AJA KUMO returned invalid configuration events')
        for (const item of events) this.#event(object(item))
        await delay(25, undefined, { signal })
      }
    } catch (error) {
      if (!signal.aborted) this.#fail(error)
    }
  }

  #event(event: JsonObject): void {
    if (typeof event.param_id !== 'string') return
    const salvo = /^eParamID_Salvo([1-8])$/u.exec(event.param_id)
    if (salvo !== null) {
      this.#salvoNames.set(Number(salvo[1]), salvoName(event.str_value))
      this.#publishNames(this.#state.labelsDegraded)
      return
    }
    const route = /^eParamID_XPT_Destination([0-9]+)_Status$/u.exec(event.param_id)
    if (route !== null) {
      const destination = address(route[1], this.#state.detectedDestinationCount ?? 0)
      const source = address(event.int_value, this.#state.detectedSourceCount ?? 0)
      if (destination <= (this.#state.destinationCount ?? 0)) {
        this.#observations.set(destination, (this.#observations.get(destination) ?? 0) + 1)
        this.#route(destination, source)
      }
      return
    }
    const name = /^eParamID_XPT_(Source|Destination)([0-9]+)_Line_([12])$/u.exec(event.param_id)
    if (name !== null) {
      const source = name[1] === 'Source'
      const number = address(
        name[2],
        source
          ? (this.#state.detectedSourceCount ?? 0)
          : (this.#state.detectedDestinationCount ?? 0),
      )
      if (
        number > (source ? (this.#state.sourceCount ?? 0) : (this.#state.destinationCount ?? 0))
      )
        return
      const lines = source ? this.#sourceLines : this.#destinationLines
      const current = lines.get(number) ?? ['', '']
      lines.set(
        number,
        name[3] === '1'
          ? [label(event.str_value), current[1]]
          : [current[0], label(event.str_value)],
      )
      this.#publishNames(this.#state.labelsDegraded)
      return
    }
    const lock = /^eParamID_XPT_Destination([0-9]+)_Locked$/u.exec(event.param_id)
    if (lock !== null) {
      const destination = address(lock[1], this.#state.detectedDestinationCount ?? 0)
      if (destination > (this.#state.destinationCount ?? 0)) return
      const update = Object.freeze({
        destination,
        state: locked(event.int_value) ? 'locked' : 'unlocked',
      } as const)
      this.#locks.set(destination, update)
      this.#state = Object.freeze({
        ...this.#state,
        locks: Object.freeze([...this.#locks.values()]),
      })
      this.#emit({ type: 'lock', lock: update })
    }
    if (
      /^eParamID_(NumberOfSources|NumberOfDestinations|KumoProductID)$/u.test(event.param_id)
    ) {
      throw new Error('AJA KUMO device configuration changed; reconnecting')
    }
  }

  #route(destination: number, source: number): void {
    if (this.#routes.get(destination) === source) return
    this.#routes.set(destination, source)
    const previousRevision = this.#state.revision
    this.#state = Object.freeze({
      ...this.#state,
      revision: previousRevision + 1,
      routes: Object.freeze(
        [...this.#routes]
          .filter(([, value]) => value <= (this.#state.sourceCount ?? 0))
          .map(([destination, source]) => Object.freeze({ destination, source })),
      ),
    })
    this.#emit({
      type: 'route',
      crosspoint: Object.freeze({ destination, source }),
      previousRevision,
      revision: this.#state.revision,
    })
  }

  #publishNames(degraded: boolean): void {
    const catalog = (lines: Map<number, [string, string]>): readonly VideohubRouterLabel[] =>
      Object.freeze(
        [...lines]
          .sort(([left], [right]) => left - right)
          .map(([address, parts]) =>
            Object.freeze({ address, name: parts.filter(Boolean).join(' ').slice(0, 128) }),
          ),
      )
    this.#state = Object.freeze({
      ...this.#state,
      sources: catalog(this.#sourceLines),
      destinations: catalog(this.#destinationLines),
      catalogRevision: this.#state.catalogRevision + 1,
      labelsDegraded: degraded,
      catalogStale: false,
    })
    this.#emit({
      type: 'names',
      names: {
        revision: this.#state.catalogRevision,
        sources: this.#state.sources,
        destinations: this.#state.destinations,
        degraded,
        stale: false,
      },
    })
  }

  #get(paramid: string, signal: AbortSignal): Promise<JsonObject> {
    return this.#config({ action: 'get', paramid }, signal).then(object)
  }

  #config(
    params: Readonly<{ action: string } & Record<string, string>>,
    signal: AbortSignal,
    timeoutMs?: number,
  ): Promise<unknown> {
    // `action` comes first, as the KUMO's own web page and the Companion module send it.
    return this.#transport.request(
      `/config?${new URLSearchParams({ action: params.action, configid: '0', ...params })}`,
      signal,
      undefined,
      timeoutMs,
    )
  }

  #signal(): AbortSignal {
    this.#lifetime.signal.throwIfAborted()
    if (this.#connectionId === null) throw new Error('AJA KUMO is not connected')
    return this.#lifetime.signal
  }

  #assertConnected(): void {
    if (this.#state.phase !== 'connected') throw new Error('AJA KUMO is not connected')
  }

  #fail(error: unknown): void {
    const message = error instanceof Error ? error.message : 'AJA KUMO protocol error'
    this.disconnect()
    this.#phase('disconnected', message)
  }

  #phase(phase: VideohubSnapshot['phase'], error: string | null): void {
    this.#state = Object.freeze({ ...this.#state, phase, lastError: error })
    this.#emit({ type: 'phase', phase, error })
  }

  #emit(event: VideohubClientEvent): void {
    for (const listener of this.#listeners) {
      try {
        listener(event)
      } catch {
        /* Observers cannot interrupt the router transport. */
      }
    }
  }
}

/**
 * A name the router won't give: older firmware has none (404), and a KUMO answers 406 for a
 * setting it doesn't have. Its number stands in, and routing goes on; a name never takes the
 * router offline.
 */
function kumoReason(error: unknown): string {
  if (error instanceof KumoHttpError)
    return error.status === 401 || error.status === 403
      ? error.message
      : `HTTP ${String(error.status)}`
  return error instanceof Error ? error.message : String(error)
}

function unreadableName(error: unknown): boolean {
  return error instanceof KumoHttpError && (error.status === 404 || error.status === 406)
}
