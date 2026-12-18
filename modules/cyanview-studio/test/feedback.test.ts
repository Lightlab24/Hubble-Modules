import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ModuleFeedbackSchema,
  moduleMatrixColumnActionId,
  type ModuleContext,
  type ModuleFeedback,
  type ModuleFeedbackSubscription,
  type ModuleInstance,
} from '@hubble/module-sdk'
import type { CyanViewStudioConnectionManagerContract } from '../src/cyanview-studio-connection-manager.js'
import type { CyanViewStudioCatalog, CyanViewStudioNode } from '../src/cyanview-studio-http-client.js'
import {
  CyanViewStudioFeedback,
  cyanViewStudioLane,
  cyanViewStudioRowFeedback,
  type CyanViewStudioObservation,
} from '../src/feedback.js'
import { matrix } from '../src/matrix.js'
import module from '../src/module.js'
import { startFakeStudio, type FakeStudio } from './fake-studio.js'

const catalog = (overrides: Partial<CyanViewStudioCatalog> = {}): CyanViewStudioCatalog => ({
  studioOpen: true,
  selectedFeed: 2,
  panelsLocked: false,
  feeds: [
    { id: 152, number: 1, name: 'Feed 1', cameraId: 'cam1', powerGrade: 'SLOG3' },
    { id: 153, number: 2, name: 'Feed 2', cameraId: null, powerGrade: null },
  ],
  powerGrades: [
    { id: 70, name: 'SLOG3' },
    { id: 71, name: 'Rec709' },
  ],
  fxPresets: [],
  ...overrides,
})
const node = (number: number, name: string, enabled: boolean, selected = false): CyanViewStudioNode => ({
  id: String(number + 10),
  number,
  name,
  enabled,
  selected,
})
const NODES = [node(1, 'SLOG 3', true), node(2, 'Grade', false, true), node(3, 'ODT', true)]
const seen = (overrides: Partial<CyanViewStudioObservation> = {}): CyanViewStudioObservation => ({
  observedAt: '2026-12-18T00:00:00.000Z',
  catalog: catalog(),
  fade: { enabled: true, durationMs: 1000, steps: 29 },
  nodes: new Map([
    ['id:152', NODES],
    ['id:153', [node(1, 'Primaries', false)]],
  ]),
  ...overrides,
})
const shows = (values: Record<string, unknown>, observation = seen()) => {
  const look = cyanViewStudioRowFeedback(values, observation)
  return look.state === 'unavailable' ? 'unknown' : (look.appearance?.triggers ?? [])
}

describe('what a key shows', () => {
  it('shows a node on or off, and selected, on the feed the row names or the open one', () => {
    const row = (feed: unknown, node: unknown) => ({
      actionType: 'node-on',
      'module.feed': feed,
      feedNumber: node,
    })
    expect(shows(row('1', 'grade'))).toEqual(['node-off', 'node-selected'])
    expect(shows(row(1, 3))).toEqual(['node-on'])
    expect(shows(row('camera:cam1', 'id:11'))).toEqual(['node-on'])
    expect(shows(row('id:152', 'ODT'))).toEqual(['node-on'])
    // No Feed: the open feed, which is feed 2.
    expect(shows(row(null, 'Primaries'))).toEqual(['node-off'])
    expect(shows(row('', 'Primaries'))).toEqual(['node-off'])
    expect(shows({ actionType: 'select-node', 'module.feed': '1', feedNumber: 'Grade' })).toEqual([
      'selected-node',
    ])
    expect(shows({ actionType: 'select-node', 'module.feed': '1', feedNumber: 'ODT' })).toEqual([])
  })

  it('shows the Power Grade last applied, the fade, the panel lock and the open feed', () => {
    expect(
      shows({ actionType: 'apply-power-grade', 'module.feed': '1', feedNumber: 'slog3' }),
    ).toEqual(['grade-applied'])
    expect(
      shows({ actionType: 'apply-power-grade', 'module.feed': '1', feedNumber: 70 }),
    ).toEqual(['grade-applied'])
    expect(
      shows({ actionType: 'apply-power-grade', 'module.feed': '1', feedNumber: 'Rec709' }),
    ).toEqual([])
    expect(
      shows({ actionType: 'apply-power-grade', 'module.feed': null, feedNumber: 'SLOG3' }),
    ).toEqual([])
    expect(shows({ actionType: 'fade-on' })).toEqual(['fade-on'])
    expect(
      shows({ actionType: 'fade-on' }, seen({ fade: { enabled: false, durationMs: 0, steps: 0 } })),
    ).toEqual([])
    expect(shows({ actionType: 'lock-panels' })).toEqual([])
    expect(shows({ actionType: 'lock-panels' }, seen({ catalog: catalog({ panelsLocked: true }) }))).toEqual([
      'panels-locked',
    ])
    expect(shows({ actionType: 'select-feed-number', feedNumber: 2 })).toEqual(['feed-open'])
    expect(shows({ actionType: 'select-feed-number', feedNumber: 1 })).toEqual([])
    expect(shows({ actionType: 'select-feed-id', feedNumber: 153 })).toEqual(['feed-open'])
    expect(shows({ actionType: 'select-feed', feedNumber: 'cam1' })).toEqual([])
    // A row saved before the Value cell was shared kept its feed in a cell of its own.
    expect(shows({ actionType: 'select-feed-id', feedNumber: null, feedId: 153 })).toEqual(['feed-open'])
    expect(shows({ actionType: 'select-feed', feedNumber: '', cameraId: 'cam1' })).toEqual([])
  })

  it('lights nothing for what Studio does not report, and says unknown for what it cannot find', () => {
    expect(shows({ actionType: 'apply-fx-preset', 'module.feed': '1', feedNumber: 'Soft' })).toEqual([])
    expect(shows({ actionType: '' })).toEqual([])
    expect(shows({})).toEqual([])
    expect(shows({ actionType: 'node-on', 'module.feed': '1', feedNumber: 'Missing' })).toBe('unknown')
    expect(shows({ actionType: 'node-on', 'module.feed': '9', feedNumber: 'Grade' })).toBe('unknown')
    expect(shows({ actionType: 'select-feed-number', feedNumber: 9 })).toBe('unknown')
    expect(shows({ actionType: 'fade-on' }, seen({ fade: null }))).toBe('unknown')
    expect(shows({ actionType: 'lock-panels' }, seen({ catalog: null }))).toBe('unknown')
    expect(
      shows(
        { actionType: 'node-on', feedNumber: 'Grade' },
        seen({ catalog: catalog({ selectedFeed: null }) }),
      ),
    ).toBe('unknown')
  })

  it('says in the lane which feed is open, and when Studio is not answering', () => {
    expect(cyanViewStudioLane(seen())).toEqual({ summary: 'Open feed: 2 — Feed 2' })
    expect(cyanViewStudioLane(seen({ catalog: catalog({ panelsLocked: true, selectedFeed: 1 }) }))).toEqual({
      summary: 'Open feed: 1 — Feed 1 · Panels locked',
    })
    expect(cyanViewStudioLane(seen({ catalog: catalog({ selectedFeed: null }) }))).toEqual({
      summary: 'No feed open',
    })
    expect(cyanViewStudioLane(seen({ catalog: null }))).toEqual({
      warning: 'CyanView Studio is not answering',
    })
    expect(cyanViewStudioLane(seen({ catalog: catalog({ studioOpen: false }) }))).toEqual({
      warning: 'No CyanView Studio window is open',
    })
  })

  it('declares a trigger for every state a key reports, each for its own action', () => {
    const ids = matrix.triggers?.map((trigger) => trigger.id)
    expect(ids).toEqual([
      'node-on',
      'node-off',
      'node-selected',
      'selected-node',
      'grade-applied',
      'fade-on',
      'panels-locked',
      'feed-open',
    ])
    expect(matrix.triggerField).toBe('feedbackColor')
  })
})

describe('following Studio for the keys', () => {
  const COLUMN = '33333333-3333-4333-8333-333333333333'
  const row = (actionId: string, values: Record<string, unknown>): ModuleFeedbackSubscription => ({
    id: 'matrix',
    fields: { actionId, actionColumnId: COLUMN, values: values as never },
  })
  const setup = (hostFeatures?: string[]) => {
    const reads = {
      catalog: vi.fn<CyanViewStudioConnectionManagerContract['catalog']>(() => Promise.resolve(catalog())),
      nodes: vi.fn<CyanViewStudioConnectionManagerContract['nodes']>(() => Promise.resolve(NODES)),
      fade: vi.fn<CyanViewStudioConnectionManagerContract['fade']>(() =>
        Promise.resolve({ enabled: true, durationMs: 1000, steps: 29 }),
      ),
    }
    const published: ModuleFeedback[] = []
    const feedback = new CyanViewStudioFeedback(reads, () => 'c', (value) => published.push(value), {
      intervalMs: 60_000,
      offlineIntervalMs: 60_000,
      hostFeatures,
    })
    return { reads, published, feedback }
  }
  let stop: (() => void) | undefined
  afterEach(() => {
    stop?.()
  })

  it('reads only what the keys show, each feed’s nodes once', async () => {
    const { reads, published, feedback } = setup()
    stop = () => {
      feedback.stop()
    }
    const first = feedback.watch([
      row('a', { actionType: 'node-on', 'module.feed': '1', feedNumber: 'Grade' }),
      row('b', { actionType: 'select-node', 'module.feed': 'camera:cam1', feedNumber: 'ODT' }),
      row('c', { actionType: 'node-on', 'module.feed': null, feedNumber: 'ODT' }),
      row('d', { actionType: 'lock-panels' }),
    ])
    // Before Studio is read, the keys that show it are unknown.
    expect(published.map((item) => item.state)).toEqual(['unavailable', 'unavailable', 'unavailable', 'unavailable'])
    await first
    expect(reads.catalog).toHaveBeenCalled()
    expect(reads.fade).not.toHaveBeenCalled()
    expect(reads.nodes.mock.calls.map(([, feed]) => feed).sort()).toEqual(['id:152', 'id:153'])
    for (const item of published) expect(ModuleFeedbackSchema.safeParse(item).success).toBe(true)
    expect(published.slice(4).map((item) => item.appearance?.triggers)).toEqual([
      ['node-off', 'node-selected'],
      [],
      ['node-on'],
      [],
    ])

    // Read again with nothing changed: nothing is sent again.
    await feedback.refresh()
    expect(published).toHaveLength(8)
    // The panels get locked in Studio: only that key is sent.
    reads.catalog.mockResolvedValue(catalog({ panelsLocked: true }))
    await feedback.refresh()
    expect(published.slice(8)).toMatchObject([
      { fields: { actionId: 'd' }, state: 'active', appearance: { triggers: ['panels-locked'] } },
    ])
  })

  it('reads the fade only for a fade key, and shows unknown while Studio is not answering', async () => {
    const { reads, published, feedback } = setup()
    stop = () => {
      feedback.stop()
    }
    await feedback.watch([row('f', { actionType: 'fade-on' })])
    expect(reads.fade).toHaveBeenCalledOnce()
    expect(published.at(-1)).toMatchObject({ state: 'active', appearance: { triggers: ['fade-on'] } })
    reads.catalog.mockRejectedValue(new Error('offline'))
    await feedback.refresh()
    expect(published.at(-1)).toMatchObject({ state: 'unavailable', observedAt: null })
  })

  it('says the open feed in the lane only to a Hubble that has lanes', async () => {
    const column = {
      id: 'matrix',
      fields: { actionId: moduleMatrixColumnActionId(COLUMN), actionColumnId: COLUMN },
    }
    const old = setup([])
    await old.feedback.watch([column])
    expect(old.published.at(-1)?.appearance).toEqual({})
    old.feedback.stop()

    const current = setup(['module-matrix-summary-v1'])
    stop = () => {
      current.feedback.stop()
    }
    await current.feedback.watch([column])
    expect(current.published.at(-1)?.appearance).toEqual({ lane: { summary: 'Open feed: 2 — Feed 2' } })
  })

  it('stops reading Studio when no key follows it', async () => {
    const { reads, feedback } = setup()
    stop = () => {
      feedback.stop()
    }
    await feedback.watch([])
    await feedback.refresh()
    expect(reads.catalog).not.toHaveBeenCalled()
  })
})

describe('keys against the fake Studio', () => {
  let studio: FakeStudio | undefined
  let instance: ModuleInstance | undefined
  afterEach(async () => {
    await instance?.dispose()
    await studio?.close()
    instance = undefined
    studio = undefined
  })

  it('lights a key from Studio, and again soon after its own press changes Studio', async () => {
    studio = await startFakeStudio()
    const published: ModuleFeedback[] = []
    const publishState = vi.fn()
    const context: ModuleContext = {
      instanceId: 'cyan-feedback-test',
      scope: {
        kind: 'connection',
        workspaceId: '11111111-1111-4111-8111-111111111111',
        connectionId: '22222222-2222-4222-8222-222222222222',
      },
      settings: { host: '127.0.0.1', port: studio.port, requestTimeoutMs: 1000 },
      log() {},
      publishEvent() {},
      publishState,
      publishFeedback: (value) => {
        published.push(ModuleFeedbackSchema.parse(value))
      },
    }
    instance = module.createInstance(context)
    await instance.start()
    await vi.waitFor(() => {
      expect(publishState).toHaveBeenCalledWith(expect.objectContaining({ phase: 'ready' }))
    })
    const values = {
      actionType: 'node-toggle',
      enabled: true,
      'module.feed': '1',
      feedNumber: 'Grade',
      
    }
    const signal = new AbortController().signal
    await instance.subscribeFeedback?.(
      [{ id: 'matrix', fields: { actionId: 'grade', actionColumnId: 'col', values } }],
      { signal },
    )
    const triggers = () => published.filter((item) => item.fields?.actionId === 'grade').at(-1)?.appearance?.triggers
    await vi.waitFor(() => {
      expect(triggers()).toEqual(['node-on'])
    })

    const pressed = Date.now()
    expect(
      await instance.execute(
        'matrix',
        { values },
        { executionId: 'x', gesture: 'press', wrap: false, signal, log() {} },
      ),
    ).toMatchObject({ status: 'success' })
    await vi.waitFor(
      () => {
        expect(triggers()).toEqual(['node-off'])
      },
      { timeout: 2_000, interval: 10 },
    )
    // Well before the next twice-a-second read would have shown it.
    expect(Date.now() - pressed).toBeLessThan(450)
    expect(studio.commands.filter((command) => command.method !== 'GET')).toHaveLength(1)
  })
})
