import type { AjaKumoConnectionDefinition } from './config.js'

import type { RouterNamesService } from '@hubble/router-runtime/router-names'
import {
  SingleLevelRouterConnectionManager,
  type SingleLevelRouterManagedClient,
} from '@hubble/router-runtime/single-level-manager'
import {
  isSingleLevelNamesClient,
  singleLevelNamesService,
} from '@hubble/router-runtime/single-level-names'
import { createSimulatedSingleLevelClient } from '@hubble/router-runtime/simulated-single-level-client'
import { AjaKumoClient } from './aja-kumo-client.js'

export type AjaKumoManagedClientFactory = (
  definition: AjaKumoConnectionDefinition,
) => SingleLevelRouterManagedClient

/**
 * AJA documents a KUMO button name as 8 characters a line or less (KUMO release notes 4.7.1),
 * so Hubble sends no longer line.
 */
export const KUMO_NAME_LINE_LENGTH = 8

/** KUMO shares the same routing, confirmation, and group contracts as other Hubble routers. */
export class AjaKumoConnectionManager extends SingleLevelRouterConnectionManager {
  readonly #names = new Map<string, RouterNamesService>()

  constructor(
    createClient: AjaKumoManagedClientFactory = (definition) => new AjaKumoClient(definition),
  ) {
    super('aja-kumo', (definition) => {
      if (definition.type !== 'aja-kumo') throw new Error('Invalid AJA KUMO definition')
      // A simulated KUMO runs in the worker; it never reaches a test factory or the network.
      const client =
        definition.simulated === true
          ? createSimulatedSingleLevelClient(definition)
          : createClient(definition)
      // Line 1 and Line 2 of each name, on the Names tab.
      this.#names.delete(definition.connectionId)
      if (isSingleLevelNamesClient(client))
        this.#names.set(
          definition.connectionId,
          singleLevelNamesService(client, {
            layout: 'two-lines',
            maxLength: KUMO_NAME_LINE_LENGTH,
            product: 'AJA KUMO',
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
