import { expect, it } from 'vitest'
import type { ModuleState } from '@hubble/module-sdk'
import { ConnectionDefinitionSchema } from '../src/config.js'
import manifest from '../src/manifest.js'
import { matrix, matrixAction, matrixFeedback } from '../src/matrix.js'

const state: ModuleState = {
  phase: 'ready',
  message: null,
  observedAt: '2026-12-10T10:00:00.000Z',
  values: {},
}
const pipeline = (recordingState: string) => ({ pipelineId: 'p', recordingState })
function observe(
  fields: Record<string, unknown>,
  connection: unknown,
  hostFeatures?: readonly string[],
) {
  return matrixFeedback({
    state,
    events: new Map(),
    data: new Map([['driver.snapshots', [{ connection }]]]),
    feedback: new Map(),
    fields: fields as never,
    settings: {},
    hostFeatures,
  })
}
const connected = (pipelines: unknown[], timerEnabled = false) => ({
  phase: 'connected',
  state: { app: { anyRecording: false, timerEnabled, timerMinutes: 30 }, pipelines },
})
const column = { actionId: 'column-abc', actionColumnId: 'abc' }

it('says how many slots record and the timer on the lane, where Hubble draws it', () => {
  const lanes = ['module-matrix-summary-v1']
  expect(
    observe(column, connected([pipeline('recording'), pipeline('idle')], true), lanes).appearance,
  ).toEqual({ lane: { summary: 'Recording 1 of 2 slots · Timer 30 min' } })
  expect(observe(column, connected([pipeline('idle')]), lanes).appearance).toEqual({
    lane: { summary: 'Not recording' },
  })
  // While Light Encode is away the lane says nothing, as installed (owner decision 15).
  expect(observe(column, { phase: 'disconnected', state: null }, lanes).appearance).toEqual({
    lane: null,
  })
  // A Hubble without the feature would refuse a lane, so the column is answered as a row.
  expect(observe(column, connected([])).appearance).toEqual({ backgroundColor: null })
})

it('gives a row that shows nothing the time of the state, not of the clock', () => {
  const row = { actionId: 'row', values: { actionType: 'timer-toggle', feedback: false } }
  expect(observe(row, connected([])).observedAt).toBe(state.observedAt)
  expect(observe(row, connected([]))).toEqual(observe(row, connected([])))
  // Before any state there is still a time, since an inactive row must carry one.
  const early = matrixFeedback({
    state: undefined,
    events: new Map(),
    data: new Map(),
    feedback: new Map(),
    fields: row as never,
    settings: {},
  })
  expect(early.observedAt).toMatch(/^\d{4}-/)
  expect(early).toEqual(
    matrixFeedback({
      state: undefined,
      events: new Map(),
      data: new Map(),
      feedback: new Map(),
      fields: row as never,
      settings: {},
    }),
  )
})

it.each([
  [{ actionType: 'record-toggle-slot', actionValue: 0 }, /^Slot must be a whole number from 1 to 999\. Check the Slot \/ Minutes cell\.$/],
  [{ actionType: 'record-toggle-slot', actionValue: 'two' }, /^Slot must be/],
  [{ actionType: 'timer-set-minutes', actionValue: 1441 }, /^Minutes must be a whole number from 0 to 1440\./],
  [{ actionType: '', actionValue: 1 }, /^Choose an action for this row\.$/],
] as const)('refuses %o with a sentence, never a schema report', (values, message) => {
  expect(() => matrixAction({ values })).toThrow(message)
})

it('lights a new row by default and has no port setting, which has one value', () => {
  expect(matrix.fields.find((field) => field.id === 'feedback')?.default).toBe(true)
  expect(manifest.settings.map((setting) => setting.id)).toEqual(['host', 'requestTimeoutMs'])
  const saved = {
    connectionId: '22222222-2222-4222-8222-222222222222',
    type: 'lightencode',
    name: 'Light Encode',
    enabled: true,
    host: '127.0.0.1',
    requestTimeoutMs: 3000,
    schemaVersion: 1,
  }
  expect(ConnectionDefinitionSchema.parse(saved).port).toBe(59613)
  expect(ConnectionDefinitionSchema.parse({ ...saved, port: 59613 }).port).toBe(59613)
  expect(ConnectionDefinitionSchema.safeParse({ ...saved, port: 1 }).success).toBe(false)
})
