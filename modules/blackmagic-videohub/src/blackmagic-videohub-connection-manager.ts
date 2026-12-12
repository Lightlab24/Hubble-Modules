import { VideohubClient } from '@hubble/protocol-videohub'
import type { BlackmagicVideohubConnectionDefinition } from './config.js'

import type { RouterNamesService } from '@hubble/router-runtime/router-names'
import {
  SingleLevelRouterConnectionManager,
  type SingleLevelRouterManagedClient,
} from '@hubble/router-runtime/single-level-manager'
import {
  isSingleLevelNamesClient,
  singleLevelNamesService,
  type SingleLevelNamesClient,
} from '@hubble/router-runtime/single-level-names'
import { createSimulatedSingleLevelClient } from '@hubble/router-runtime/simulated-single-level-client'
import { VideohubNames } from './videohub-names.js'

export type BlackmagicVideohubManagedClient = SingleLevelRouterManagedClient
export type BlackmagicVideohubManagedClientFactory = (
  definition: BlackmagicVideohubConnectionDefinition,
) => BlackmagicVideohubManagedClient

/** The longest label Hubble reads back from a Videohub as a name (protocol-videohub). */
export const VIDEOHUB_LABEL_LENGTH = 128

export class BlackmagicVideohubConnectionManager extends SingleLevelRouterConnectionManager {
  readonly #names = new Map<string, RouterNamesService>()

  constructor(createClient: BlackmagicVideohubManagedClientFactory = defaultClientFactory) {
    super('blackmagic-videohub', (definition) => {
      if (definition.type !== 'blackmagic-videohub')
        throw new Error('Invalid Videohub definition')
      // A simulated Videohub runs in the worker; it never reaches a test factory or the network.
      const client =
        definition.simulated === true
          ? createSimulatedSingleLevelClient(definition)
          : createClient(definition)
      // Each input and output label, on the Names tab.
      const labels: SingleLevelNamesClient | null =
        client instanceof VideohubClient
          ? new VideohubNames(client)
          : isSingleLevelNamesClient(client)
            ? client
            : null
      this.#names.delete(definition.connectionId)
      if (labels !== null)
        this.#names.set(
          definition.connectionId,
          singleLevelNamesService(labels, {
            layout: 'name',
            maxLength: VIDEOHUB_LABEL_LENGTH,
            product: 'Videohub',
          }),
        )
      return client
    })
  }

  names(connectionId: string): RouterNamesService | null {
    return this.#names.get(connectionId) ?? null
  }

  override stop(): void {
    super.stop()
    this.#names.clear()
  }
}

function defaultClientFactory(
  definition: BlackmagicVideohubConnectionDefinition,
): BlackmagicVideohubManagedClient {
  return new VideohubClient({
    host: definition.host,
    port: definition.port,
    requestTimeoutMs: definition.requestTimeoutMs,
    ...(definition.sourceLimit === undefined ? {} : { sourceLimit: definition.sourceLimit }),
    ...(definition.destinationLimit === undefined
      ? {}
      : { destinationLimit: definition.destinationLimit }),
  })
}
