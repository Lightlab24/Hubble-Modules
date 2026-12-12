import { MultiLevelRouterConnectionManager } from '@hubble/router-runtime/multi-level-manager'
import { readOnlyNamesService } from '@hubble/router-runtime/read-only-names'
import type { RouterNamesService } from '@hubble/router-runtime/router-names'
import { createSimulatedMultiLevelClient } from '@hubble/router-runtime/simulated-multi-level-client'
import { EvertzQuartzClient } from './quartz/client.js'

/** Why a Quartz's names are shown and not changed (owner, Dec 12 2026). */
export const QUARTZ_NAMES_READ_ONLY =
  "Quartz names can't be changed from Hubble until renaming has been tried on a Quartz"

export class EvertzQuartzConnectionManager extends MultiLevelRouterConnectionManager {
  readonly #names = new Map<string, RouterNamesService>()

  constructor() {
    super('evertz-quartz', (definition) => {
      if (definition.type !== 'evertz-quartz')
        throw new Error('Invalid Evertz Quartz definition')
      // A simulated Quartz runs in the worker and never opens a socket.
      const client =
        definition.simulated === true
          ? createSimulatedMultiLevelClient(definition)
          : new EvertzQuartzClient(definition)
      // Its names on the Names tab, to read.
      this.#names.set(
        definition.connectionId,
        readOnlyNamesService(client, { product: 'Quartz', reason: QUARTZ_NAMES_READ_ONLY }),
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
