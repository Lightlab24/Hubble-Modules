import {
  MAX_ROSS_SWP08_COMPLETED_ROUTE_OPERATIONS,
  type RossSwp08InterrogateRequest,
  type RossSwp08InterrogateResult,
  type RossSwp08InterrogateTargetOutcome,
  type RossSwp08RouteCrosspointsRequest,
  type RossSwp08RouteCrosspointsResult,
  type RossSwp08RouteTargetOutcome,
} from '@hubble/router-runtime/routing-state'
import { routeSource } from './multi-level-confirmation.js'
import {
  MAX_PENDING_LEGACY_ROUTES,
  destinationMaximum,
  sourceMaximum,
} from './multi-level-limits.js'
import {
  appendInterrogateOutcomes,
  appendRemainingInterrogateOutcomes,
  appendRemainingRouteOutcomes,
  appendRouteOutcomes,
  interrogatePartial,
  routePartial,
} from './multi-level-requests.js'
import { errorMessage } from './multi-level-snapshot.js'
import { type ManagedEntry } from './multi-level-types.js'
import { validateAddress } from './multi-level-validation.js'

export interface MultiLevelCommandsContext {
  assertConnected(connectionId: string, entry: ManagedEntry, epoch: number): void
  synchronizeAfterCommand(entry: ManagedEntry): void
  emit(): void
  entryConnected(connectionId: string, entry: ManagedEntry, epoch: number): boolean
  isCurrentEntry(connectionId: string, entry: ManagedEntry): boolean
}

export function queueLegacyRoute(
  runtime: MultiLevelCommandsContext,
  connectionId: string,
  entry: ManagedEntry,
  source: number,
  destination: number,
  levels: readonly number[],
  signal?: AbortSignal,
): Promise<void> {
  signal?.throwIfAborted()
  validateAddress(source, sourceMaximum(entry), 'source')
  validateAddress(destination, destinationMaximum(entry), 'destination')
  if (entry.pendingLegacyRoutes >= MAX_PENDING_LEGACY_ROUTES) {
    throw new Error('Ross route submission queue capacity exceeded')
  }
  const epoch = entry.transportEpoch
  runtime.assertConnected(connectionId, entry, epoch)
  entry.pendingLegacyRoutes += 1
  const operation = enqueueCommand(runtime, entry, async () => {
    signal?.throwIfAborted()
    runtime.assertConnected(connectionId, entry, epoch)
    await entry.client.setCrosspoint({ source, destination, levels })
    runtime.assertConnected(connectionId, entry, epoch)
    runtime.synchronizeAfterCommand(entry)
  })
  return operation.then(
    () => {
      entry.pendingLegacyRoutes = Math.max(0, entry.pendingLegacyRoutes - 1)
    },
    (error: unknown) => {
      entry.pendingLegacyRoutes = Math.max(0, entry.pendingLegacyRoutes - 1)
      if (!(signal?.aborted && error === signal.reason) && runtime.isCurrentEntry(connectionId, entry)) {
        entry.lastError = `Last submitted route failed: ${errorMessage(error)}`
        runtime.emit()
      }
      throw error
    },
  )
}

/**
 * Sends one route command. Every destination's levels go as one write, and the writes of all its
 * destinations are handed to the client before any is awaited, so the router confirms them
 * together: a salvo takes about one confirmation's time, not one per crosspoint. What each
 * crosspoint holds is checked first, all at the same instant. A destination with a level that
 * changed since the request was made is left alone whole (that level `conflict`, its others
 * `not_attempted`); the other destinations still go, as they do when one write fails.
 */
export async function executeRouteRequest(
  runtime: MultiLevelCommandsContext,
  connectionId: string,
  entry: ManagedEntry,
  epoch: number,
  request: RossSwp08RouteCrosspointsRequest,
): Promise<RossSwp08RouteCrosspointsResult> {
  type Outcome = RossSwp08RouteTargetOutcome['outcome']
  const slots: {
    readonly mapping: RossSwp08RouteCrosspointsRequest['mappings'][number]
    readonly level: number
    outcome: Outcome
  }[] = []
  const writes: Promise<void>[] = []
  const connected = runtime.entryConnected(connectionId, entry, epoch)
  for (const mapping of request.mappings) {
    const own = mapping.levels.map((level, index) => {
      const current = routeSource(entry, mapping.destination, level)
      const expected = mapping.expected[index]?.source
      const outcome: Outcome | 'send' = !connected
        ? 'not_attempted'
        : current === mapping.source
          ? 'already_confirmed'
          : expected === undefined || current !== expected
            ? 'conflict'
            : 'send'
      return { mapping, level, outcome }
    })
    const conflicted = own.some(({ outcome }) => outcome === 'conflict')
    const sending = own.flatMap((slot) => {
      const waits = slot.outcome === 'send'
      const kept = { mapping, level: slot.level, outcome: 'not_attempted' as Outcome }
      if (!waits) kept.outcome = slot.outcome as Outcome
      slots.push(kept)
      return waits && !conflicted ? [kept] : []
    })
    if (sending.length === 0) continue
    const failed = (error: unknown): void => {
      const outcome = /NAK|reject/iu.test(errorMessage(error)) ? 'nak' : 'timeout'
      // A write of several levels fails as one; a level the router did route says so.
      for (const slot of sending)
        slot.outcome =
          routeSource(entry, mapping.destination, slot.level) === mapping.source
            ? 'acknowledged'
            : outcome
    }
    try {
      writes.push(
        entry.client
          .setCrosspoint({
            source: mapping.source,
            destination: mapping.destination,
            levels: sending.map(({ level }) => level),
          })
          .then(() => {
            runtime.assertConnected(connectionId, entry, epoch)
            runtime.synchronizeAfterCommand(entry)
            for (const slot of sending) slot.outcome = 'acknowledged'
          })
          .catch(failed),
      )
    } catch (error: unknown) {
      failed(error)
    }
  }
  await Promise.all(writes)
  const outcomes = slots.map(
    ({ mapping, level, outcome }): RossSwp08RouteTargetOutcome => ({
      mappingId: mapping.mappingId,
      source: mapping.source,
      destination: mapping.destination,
      level,
      outcome,
    }),
  )
  return outcomes.every(
    ({ outcome }) => outcome === 'acknowledged' || outcome === 'already_confirmed',
  )
    ? Object.freeze({
        status: 'acknowledged',
        operationId: request.operationId,
        outcomes: Object.freeze(outcomes),
      })
    : routePartial(request.operationId, outcomes)
}

/**
 * The same command one crosspoint at a time, stopping at the first that fails: the result Hubble's
 * own router view is written for (only `not_attempted` may follow a failed crosspoint). The
 * module's page and salvos use `executeRouteRequest`.
 */
export async function executeRouteRequestInOrder(
  runtime: MultiLevelCommandsContext,
  connectionId: string,
  entry: ManagedEntry,
  epoch: number,
  request: RossSwp08RouteCrosspointsRequest,
): Promise<RossSwp08RouteCrosspointsResult> {
  const outcomes: RossSwp08RouteTargetOutcome[] = []
  for (const mapping of request.mappings) {
    for (const [index, level] of mapping.levels.entries()) {
      if (!runtime.entryConnected(connectionId, entry, epoch)) {
        appendRouteOutcomes(outcomes, request, mapping.mappingId, level, 'not_attempted')
        return routePartial(request.operationId, outcomes)
      }
      const current = routeSource(entry, mapping.destination, level)
      const expected = mapping.expected[index]?.source
      if (current === mapping.source) {
        outcomes.push({
          mappingId: mapping.mappingId,
          source: mapping.source,
          destination: mapping.destination,
          level,
          outcome: 'already_confirmed',
        })
        continue
      }
      if (expected === undefined || current !== expected) {
        outcomes.push({
          mappingId: mapping.mappingId,
          source: mapping.source,
          destination: mapping.destination,
          level,
          outcome: 'conflict',
        })
        appendRemainingRouteOutcomes(outcomes, request, mapping.mappingId, level)
        return routePartial(request.operationId, outcomes)
      }
      try {
        await entry.client.setCrosspoint({
          source: mapping.source,
          destination: mapping.destination,
          levels: [level],
        })
        runtime.assertConnected(connectionId, entry, epoch)
        runtime.synchronizeAfterCommand(entry)
        outcomes.push({
          mappingId: mapping.mappingId,
          source: mapping.source,
          destination: mapping.destination,
          level,
          outcome: 'acknowledged',
        })
      } catch (error: unknown) {
        outcomes.push({
          mappingId: mapping.mappingId,
          source: mapping.source,
          destination: mapping.destination,
          level,
          outcome: /NAK|reject/iu.test(errorMessage(error)) ? 'nak' : 'timeout',
        })
        appendRemainingRouteOutcomes(outcomes, request, mapping.mappingId, level)
        return routePartial(request.operationId, outcomes)
      }
    }
  }
  return Object.freeze({
    status: 'acknowledged',
    operationId: request.operationId,
    outcomes: Object.freeze(outcomes),
  })
}

export async function executeInterrogation(
  runtime: MultiLevelCommandsContext,
  connectionId: string,
  entry: ManagedEntry,
  epoch: number,
  request: RossSwp08InterrogateRequest,
): Promise<RossSwp08InterrogateResult> {
  const outcomes: RossSwp08InterrogateTargetOutcome[] = []
  for (const target of request.targets) {
    if (!runtime.entryConnected(connectionId, entry, epoch)) {
      appendInterrogateOutcomes(outcomes, request, target.destination, 'not_attempted')
      return interrogatePartial(request.requestId, outcomes)
    }
    try {
      await entry.client.readDestination(target.destination, target.levels)
      runtime.assertConnected(connectionId, entry, epoch)
      runtime.synchronizeAfterCommand(entry)
      for (const level of target.levels) {
        outcomes.push({ destination: target.destination, level, outcome: 'acknowledged' })
      }
    } catch (error: unknown) {
      const outcome = /NAK|reject/iu.test(errorMessage(error)) ? 'nak' : 'timeout'
      for (const level of target.levels) {
        outcomes.push({ destination: target.destination, level, outcome })
      }
      appendRemainingInterrogateOutcomes(outcomes, request, target.destination)
      return interrogatePartial(request.requestId, outcomes)
    }
  }
  return Object.freeze({
    status: 'acknowledged',
    requestId: request.requestId,
    outcomes: Object.freeze(outcomes),
  })
}

export function enqueueCommand<T>(
  runtime: MultiLevelCommandsContext,
  entry: ManagedEntry,
  operation: () => Promise<T>,
): Promise<T> {
  const result = entry.commandTail.then(operation, operation)
  entry.commandTail = result.then(
    () => undefined,
    () => undefined,
  )
  return result
}

export function completeRouteOperation(
  runtime: MultiLevelCommandsContext,
  entry: ManagedEntry,
  operationId: string,
  hash: string,
  result: RossSwp08RouteCrosspointsResult,
): void {
  entry.activeRouteOperations.delete(operationId)
  entry.completedRouteOperations.set(operationId, { hash, result })
  while (entry.completedRouteOperations.size > MAX_ROSS_SWP08_COMPLETED_ROUTE_OPERATIONS) {
    const oldest = entry.completedRouteOperations.keys().next().value
    if (oldest === undefined) break
    entry.completedRouteOperations.delete(oldest)
  }
}
