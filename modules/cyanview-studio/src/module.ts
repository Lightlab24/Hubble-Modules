import { choicePage } from '@hubble/module-runtime-helpers/choices'
import { legacyExecution, managedModule } from '@hubble/module-runtime-helpers/managed'
import { withModuleMatrix } from '@hubble/module-runtime-helpers/matrix'
import type { HubbleModule, ModuleContext } from '@hubble/module-sdk'
import { z } from 'zod'
import { legacyActionSchemas, type ActionDefinition } from './actions.js'
import { cyanViewStudioChoiceLists } from './choices.js'
import { matrix, matrixAction } from './matrix.js'
import { ConnectionDefinitionSchema, type ConnectionDefinition } from './config.js'
import { CyanViewStudioActionExecutor } from './cyanview-studio-action-executor.js'
import { CyanViewStudioConnectionManager } from './cyanview-studio-connection-manager.js'
import { CyanViewStudioFeedback } from './feedback.js'

/** Studio applies a command just after it answers, so keys are read again this soon after. */
const AFTER_COMMAND_MS = 150

/** The package's own instance. `keys` receives the feedback that follows Studio for the Matrix. */
function studioModule(keys: { feedback: CyanViewStudioFeedback | null }): HubbleModule {
  return {
    createInstance(context: ModuleContext) {
      const manager = new CyanViewStudioConnectionManager()
      const executor = new CyanViewStudioActionExecutor(manager)
      const lists = cyanViewStudioChoiceLists(manager)
      let connectionId: string | null = null
      const feedback = new CyanViewStudioFeedback(
        manager,
        () => connectionId,
        (value) => {
          context.publishFeedback(value)
        },
        { hostFeatures: context.hostFeatures },
      )
      keys.feedback = feedback
      // Each time Studio comes online, read its lists once, so the first one opened is instant,
      // and read it for the keys at once rather than at the next turn.
      let online = false
      const stopFollowing = manager.subscribe((snapshots) => {
        const ready = snapshots[0]?.phase === 'ready'
        if (ready && !online && connectionId !== null) {
          void lists.warm(connectionId)
          void feedback.refresh()
        }
        online = ready
      })
      // A Power Grade replaces a feed's nodes. Studio applies it just after it answers.
      let rewarm: ReturnType<typeof setTimeout> | undefined
      const afterPowerGrade = () => {
        lists.stale()
        clearTimeout(rewarm)
        rewarm = setTimeout(() => {
          if (connectionId !== null) void lists.warm(connectionId)
        }, 500)
        rewarm.unref?.()
      }
      let reread: ReturnType<typeof setTimeout> | undefined
      const afterCommand = () => {
        clearTimeout(reread)
        reread = setTimeout(() => {
          void feedback.refresh()
        }, AFTER_COMMAND_MS)
        reread.unref?.()
      }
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
            execute: async (action, execution) => {
              const result = await executor.execute(action, legacyExecution(execution))
              if (result.outcome === 'success') {
                afterCommand()
                if (action.type === 'cyanview-studio.apply-power-grade') afterPowerGrade()
              }
              return result
            },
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
          return choicePage(query, await lists.list(connectionId, query.provider, query.draft))
        },
        async dispose() {
          feedback.stop()
          stopFollowing()
          clearTimeout(rewarm)
          clearTimeout(reread)
          await managed.dispose()
        },
      }
    },
  }
}

/**
 * The Matrix helper runs the rows' actions; the keys' feedback is the module's own, because it
 * follows Studio by reading it, for exactly the rows that show it.
 */
const module: HubbleModule = {
  createInstance(context) {
    const keys: { feedback: CyanViewStudioFeedback | null } = { feedback: null }
    const instance = withModuleMatrix(studioModule(keys), matrix, matrixAction).createInstance(
      context,
    )
    return {
      ...instance,
      async subscribeFeedback(subscriptions, observation) {
        keys.feedback?.watch(subscriptions.filter((item) => item.id === matrix.feedbackId))
        await instance.subscribeFeedback?.(
          subscriptions.filter((item) => item.id !== matrix.feedbackId),
          observation,
        )
      },
    }
  },
}

export default module
