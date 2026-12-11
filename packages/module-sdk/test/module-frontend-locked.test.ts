import { MessageChannel, type MessagePort } from 'node:worker_threads'
import { expect, it } from 'vitest'
import { createModuleFrontendClient, type ModuleFrontendPort } from '../src/frontend.js'

it('tells the page when Hubble stops and starts taking changes', async () => {
  const channel = new MessageChannel()
  const client = createModuleFrontendClient(frontendPort(channel.port1))
  const heard: boolean[] = []
  const stop = client.onLock((locked) => heard.push(locked))
  // Not locked to begin with: nothing is said until it changes.
  expect(heard).toEqual([])
  channel.port2.postMessage({ type: 'locked', locked: true })
  await expect.poll(() => heard).toEqual([true])
  // Said again with no change, it is not repeated.
  channel.port2.postMessage({ type: 'locked', locked: true })
  channel.port2.postMessage({ type: 'locked', locked: false })
  await expect.poll(() => heard).toEqual([true, false])
  channel.port2.postMessage({ type: 'locked', locked: true })
  await expect.poll(() => heard).toEqual([true, false, true])
  // A listener added while Hubble is locked hears so at once.
  const late: boolean[] = []
  client.onLock((locked) => late.push(locked))
  expect(late).toEqual([true])
  // A refused change is the host's sentence, and the page stays open and answered.
  channel.port2.on('message', (value: { id: string }) => {
    channel.port2.postMessage({
      type: 'error',
      id: value.id,
      message: 'Hubble is not taking changes right now. Try again in a moment.',
    })
  })
  await expect(client.call('write')).rejects.toThrow('Hubble is not taking changes right now')
  stop()
  channel.port2.postMessage({ type: 'locked', locked: false })
  await expect.poll(() => late).toEqual([true, false])
  expect(heard).toEqual([true, false, true])
  client.dispose()
  expect(() => client.onLock(() => undefined)).toThrow('Module page closed')
  channel.port2.close()
})

function frontendPort(port: MessagePort): ModuleFrontendPort {
  const listeners = new Map<(event: { data: unknown }) => void, (value: unknown) => void>()
  return {
    postMessage: (value) => {
      port.postMessage(value)
    },
    addEventListener(_type, listener) {
      const wrapped = (value: unknown) => {
        listener({ data: value })
      }
      listeners.set(listener, wrapped)
      port.on('message', wrapped)
    },
    removeEventListener(_type, listener) {
      const wrapped = listeners.get(listener)
      if (wrapped) port.off('message', wrapped)
    },
    start() {},
    close: () => {
      port.close()
    },
  }
}
