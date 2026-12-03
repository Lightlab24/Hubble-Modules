import { UltrixDatabaseClient, UltrixOgpClient } from '@hubble/protocol-ultrix-ogp'
import {
  MultiLevelRouterConnectionManager,
  type MultiLevelRouterManagedClient,
} from '@hubble/router-runtime/multi-level-manager'
import type { RouterNamesService } from '@hubble/router-runtime/router-names'
import {
  SimulatedMultiLevelRouterClient,
  createSimulatedMultiLevelClient,
} from '@hubble/router-runtime/simulated-multi-level-client'
import { simulatedNamesService } from '@hubble/router-runtime/simulated-names'
import { ultrixNamesService } from '@hubble/router-runtime/ultrix-names'
import type { RossUltrixOgpConnectionDefinition } from './config.js'

export type RossUltrixOgpManagedClient = MultiLevelRouterManagedClient
export type RossUltrixOgpManagedClientFactory = (
  definition: RossUltrixOgpConnectionDefinition,
) => RossUltrixOgpManagedClient
/** The router's names, read and changed through its database's web interface. */
export type RossUltrixNamesFactory = (
  definition: RossUltrixOgpConnectionDefinition,
) => RouterNamesService

export class RossUltrixOgpConnectionManager extends MultiLevelRouterConnectionManager {
  readonly #names = new Map<string, RouterNamesService>()

  constructor(
    createClient: RossUltrixOgpManagedClientFactory = (definition) =>
      new UltrixOgpClient(definition),
    createNames: RossUltrixNamesFactory = (definition) =>
      ultrixNamesService(
        new UltrixDatabaseClient({
          host: definition.host,
          timeoutMs: Math.max(definition.requestTimeoutMs, 5000),
          reconnectDelayMs: definition.reconnectDelayMs,
        }),
      ),
  ) {
    super('ross-ultrix-ogp', (definition) => {
      if (definition.type !== 'ross-ultrix-ogp')
        throw new Error('Invalid Ultrix OGP definition')
      // A simulated Ultrix runs in the worker; it never reaches a test factory or the network.
      const client =
        definition.simulated === true
          ? createSimulatedMultiLevelClient(definition)
          : createClient(definition)
      this.#names.get(definition.connectionId)?.close()
      this.#names.set(
        definition.connectionId,
        client instanceof SimulatedMultiLevelRouterClient
          ? simulatedNamesService(client)
          : createNames(definition),
      )
      return client
    })
  }

  names(connectionId: string): RouterNamesService | null {
    return this.#names.get(connectionId) ?? null
  }

  override stop(): void {
    super.stop()
    for (const names of this.#names.values()) names.close()
    this.#names.clear()
  }
}
