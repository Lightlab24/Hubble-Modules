import { choicePage } from '@hubble/module-runtime-helpers/choices'
import { legacyExecution, managedModule } from '@hubble/module-runtime-helpers/managed'
import { withModuleMatrix } from '@hubble/module-runtime-helpers/matrix'
import type { HubbleModule } from '@hubble/module-sdk'
import { z } from 'zod'
import { legacyActionSchemas, type ActionDefinition } from './actions.js'
import { cyanViewStudioChoiceLists } from './choices.js'
import { matrix, matrixAction } from './matrix.js'
import { ConnectionDefinitionSchema, type ConnectionDefinition } from './config.js'
import { CyanViewStudioActionExecutor } from './cyanview-studio-action-executor.js'
import { CyanViewStudioConnectionManager } from './cyanview-studio-connection-manager.js'

const module: HubbleModule = {
  createInstance(context) {
    const manager = new CyanViewStudioConnectionManager()
    const executor = new CyanViewStudioActionExecutor(manager)
    const choices = cyanViewStudioChoiceLists(manager)
    let connectionId: string | null = null
    const managed = managedModule<ConnectionDefinition, ActionDefinition>(
      'cyanview-studio',
      (definition) => {
        connectionId = definition.connectionId
        return {
          start: () => {
            manager.reconcile([definition])
          },
          stop: () => {
            manager.stop()
          },
          subscribe: (listener) => manager.subscribe(listener),
          call(method, value, signal) {
            if (signal.aborted) throw new Error('Cancelled before dispatch')
            if (method === 'selectFeed')
              return manager.selectFeed(
                definition.connectionId,
                z.string().min(1).max(64).parse(value),
              )
            if (method === 'selectFeedByNumber')
              return manager.selectFeedByNumber(
                definition.connectionId,
                z.int().min(1).parse(value),
              )
            if (method === 'selectFeedByFeedId')
              return manager.selectFeedByFeedId(definition.connectionId, z.int().parse(value))
            throw new Error('Unsupported module service')
          },
          execute: (action, execution) => executor.execute(action, legacyExecution(execution)),
        }
      },
      { kind: 'response', summary: 'CyanView Studio returned a successful command response' },
      { connection: ConnectionDefinitionSchema, actions: legacyActionSchemas },
    ).createInstance(context)
    return {
      ...managed,
      // Read-only: lists what Studio holds for the cell being edited and sends no command.
      async discoverChoices(query, observation) {
        observation.signal.throwIfAborted()
        if (connectionId === null) throw new Error('CyanView Studio is not set up')
        return choicePage(query, await choices(connectionId, query.provider, query.draft))
      },
    }
  },
}

export default withModuleMatrix(module, matrix, matrixAction)
