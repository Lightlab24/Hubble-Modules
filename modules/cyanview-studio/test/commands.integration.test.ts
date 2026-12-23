import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ModuleFeedbackSchema,
  moduleMatrixMatches,
  resolveModuleMatrixField,
  type ModuleChoiceQuery,
  type ModuleContext,
  type ModuleInstance,
} from '@hubble/module-sdk'
import { cyanViewStudioChoiceLists } from '../src/choices.js'
import {
  CyanViewStudioConnectionError,
  type CyanViewStudioConnectionManagerContract,
} from '../src/cyanview-studio-connection-manager.js'
import type { CyanViewStudioCatalog } from '../src/cyanview-studio-http-client.js'
import module from '../src/module.js'
import { matrix } from '../src/matrix.js'
import { startFakeStudio, type FakeStudio } from './fake-studio.js'

let studio: FakeStudio | undefined
let instance: ModuleInstance | undefined

afterEach(async () => {
  await instance?.dispose()
  await studio?.close()
  instance = undefined
  studio = undefined
})

const execution = {
  executionId: 'commands-test',
  gesture: 'press' as const,
  wrap: false,
  signal: new AbortController().signal,
  log() {},
}

async function start(): Promise<{ studio: FakeStudio; instance: ModuleInstance }> {
  studio = await startFakeStudio()
  const publishState = vi.fn()
  const context: ModuleContext = {
    instanceId: 'cyan-commands-test',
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
      ModuleFeedbackSchema.parse(value)
    },
  }
  instance = module.createInstance(context)
  await instance.start()
  await vi.waitFor(() => {
    expect(publishState).toHaveBeenCalledWith(expect.objectContaining({ phase: 'ready' }))
  })
  return { studio, instance }
}

/** A row as Hubble hands it to the module: every cell, with the cells its action leaves out null. */
function row(values: Record<string, unknown>) {
  const all: Record<string, unknown> = { ...values }
  for (const field of matrix.fields) {
    if (!(field.id in all)) all[field.id] = field.default
    if (!moduleMatrixMatches(field.enabledWhen, { ...all, ...values })) all[field.id] = null
  }
  return { values: all } as Parameters<ModuleInstance['execute']>[1]
}

function press(target: ModuleInstance, values: Record<string, unknown>) {
  return target.execute('matrix', row(values), execution)
}

it('opens a feed by number, ID or camera ID with the current call, never the deprecated one', async () => {
  const { studio, instance } = await start()
  for (const [actionType, feedNumber, opened] of [
    ['select-feed-number', 2, 2],
    ['select-feed-id', 152, 1],
    ['select-feed-id', 153, 2],
    ['select-feed', 'cam1', 1],
  ] as const) {
    expect(await press(instance, { actionType, feedNumber })).toMatchObject({
      status: 'success',
    })
    expect(studio.selectedFeed).toBe(opened)
  }
  expect(studio.commands).toEqual(
    [2, 'id:152', 'id:153', 'camera:cam1'].map((feed) => ({
      method: 'PUT',
      path: '/api/v1/selected-feed',
      body: { feed },
    })),
  )

  studio.studioOpen = false
  expect(
    await press(instance, { actionType: 'select-feed-number', feedNumber: 2 }),
  ).toMatchObject({
    status: 'failure',
    message: expect.stringContaining('No CyanView Studio window is open'),
  })
  expect(studio.selectedFeed).toBe(1)
})

it('runs each of the six commands from a Matrix row against Studio', async () => {
  const { studio, instance } = await start()
  const feed = studio.feeds[0]!

  expect(
    await press(instance, {
      actionType: 'apply-power-grade',
      'module.feed': '1',
      feedNumber: 'rec709'
    }),
  ).toMatchObject({ status: 'success' })
  expect(feed.power_grade).toBe('Rec709')

  expect(
    await press(instance, {
      actionType: 'apply-fx-preset',
      'module.feed': 'camera:cam1',
      feedNumber: 'Punch'
    }),
  ).toMatchObject({ status: 'success' })
  expect(feed.fx_preset).toBe('Punch')

  expect(
    await press(instance, {
      actionType: 'node-off',
      'module.feed': 'id:152',
      feedNumber: 'Grade'
      }),
  ).toMatchObject({ status: 'success' })
  expect(feed.nodes.find((node) => node.name === 'Grade')?.enabled).toBe(false)

  // A formula can hand the module a number where the operator would type text.
  expect(
    await press(instance, { actionType: 'select-node', 'module.feed': 1, feedNumber: 3 }),
  ).toMatchObject({ status: 'success' })
  expect(feed.nodes.filter((node) => node.selected).map((node) => node.name)).toEqual(['ODT'])

  expect(
    await press(instance, {
      actionType: 'fade-off',
      feedNumber: 250
    }),
  ).toMatchObject({ status: 'success' })
  expect(studio.fade).toEqual({ enabled: false, duration_ms: 250, steps: 29 })

  expect(
    await press(instance, { actionType: 'lock-panels' }),
  ).toMatchObject({ status: 'success' })
  expect(studio.panelsLocked).toBe(true)

  expect(studio.commands).toEqual([
    { method: 'PUT', path: '/api/v1/feeds/1/power-grade', body: { power_grade: 'rec709' } },
    { method: 'PUT', path: '/api/v1/feeds/camera%3Acam1/fx-preset', body: { preset: 'Punch' } },
    { method: 'PUT', path: '/api/v1/feeds/id%3A152/nodes/Grade', body: { enabled: false } },
    { method: 'PUT', path: '/api/v1/feeds/1/selected-node', body: { node: '3' } },
    { method: 'PUT', path: '/api/v1/fade', body: { enabled: false, duration_ms: 250 } },
    { method: 'PUT', path: '/api/v1/panel-lock', body: { locked: true } },
  ])
})

it('toggles a node, the fade and the panel lock from what Studio holds', async () => {
  const { studio, instance } = await start()
  const odt = studio.feeds[1]!.nodes.find((node) => node.name === 'ODT')!
  expect(odt.enabled).toBe(false)

  for (const expected of [true, false]) {
    expect(
      await press(instance, {
        actionType: 'node-toggle',
        'module.feed': '2',
        feedNumber: 'odt'
        }),
    ).toMatchObject({ status: 'success' })
    expect(odt.enabled).toBe(expected)
  }

  expect(
    await press(instance, { actionType: 'fade-toggle' }),
  ).toMatchObject({ status: 'success' })
  expect(studio.fade).toEqual({ enabled: false, duration_ms: 1000, steps: 29 })

  // A fade row's Value is its duration; blank keeps the duration set in Studio.
  expect(
    await press(instance, { actionType: 'fade-on', feedNumber: 400 }),
  ).toMatchObject({ status: 'success' })
  expect(studio.fade).toEqual({ enabled: true, duration_ms: 400, steps: 29 })
  expect(studio.commands.at(-1)).toEqual({
    method: 'PUT',
    path: '/api/v1/fade',
    body: { enabled: true, duration_ms: 400 },
  })

  for (const expected of [true, false]) {
    expect(
      await press(instance, { actionType: 'toggle-panels' }),
    ).toMatchObject({ status: 'success' })
    expect(studio.panelsLocked).toBe(expected)
  }
})

it('sends a row with no Feed to the feed open in Studio when the key is pressed', async () => {
  const { studio, instance } = await start()
  const [first, second] = studio.feeds as [FakeStudio['feeds'][0], FakeStudio['feeds'][0]]

  expect(
    await press(instance, { actionType: 'apply-power-grade', feedNumber: 'Rec709' }),
  ).toMatchObject({ status: 'success' })
  studio.selectedFeed = 2
  expect(
    await press(instance, {
      actionType: 'node-off',
      'module.feed': '',
      feedNumber: 'Grade'
      }),
  ).toMatchObject({ status: 'success' })
  expect(
    await press(instance, { actionType: 'select-node', feedNumber: 'ODT' }),
  ).toMatchObject({ status: 'success' })
  expect(
    await press(instance, { actionType: 'apply-fx-preset', feedNumber: 'Soft' }),
  ).toMatchObject({ status: 'success' })

  expect(first.power_grade).toBe('Rec709')
  expect(second.nodes.find((node) => node.name === 'Grade')?.enabled).toBe(false)
  expect(second.nodes.find((node) => node.selected)?.name).toBe('ODT')
  expect(second.fx_preset).toBe('Soft')
  expect(studio.commands.map(({ method, path }) => `${method} ${path}`)).toEqual([
    'PUT /api/v1/feeds/id%3A152/power-grade',
    'PUT /api/v1/feeds/id%3A153/nodes/Grade',
    'PUT /api/v1/feeds/id%3A153/selected-node',
    'PUT /api/v1/feeds/id%3A153/fx-preset',
  ])

  studio.selectedFeed = null
  expect(
    await press(instance, { actionType: 'select-node', feedNumber: 'Grade' }),
  ).toMatchObject({
    status: 'failure',
    message: 'No feed is open in CyanView Studio. Open one in Studio, or enter Feed.',
  })
  expect(studio.commands).toHaveLength(4)
})

it('fails a press with the reason and sends nothing more', async () => {
  const { studio, instance } = await start()

  expect(
    await press(instance, {
      actionType: 'apply-power-grade',
      'module.feed': '1',
      feedNumber: 'Missing'
    }),
  ).toMatchObject({
    status: 'failure',
    message: 'CyanView Studio refused the command: No Power Grade Missing',
  })
  expect(
    await press(instance, {
      actionType: 'select-node',
      'module.feed': '9',
      feedNumber: 'Grade'
    }),
  ).toMatchObject({ status: 'failure', message: 'CyanView Studio: No feed 9 in this project' })
  expect(
    await press(instance, {
      actionType: 'node-toggle',
      'module.feed': '1',
      feedNumber: 'Nowhere'
      }),
  ).toMatchObject({
    status: 'failure',
    message: 'CyanView Studio has no node "Nowhere" on feed 1',
  })

  studio.studioOpen = false
  expect(
    await press(instance, {
      actionType: 'apply-fx-preset',
      'module.feed': '1',
      feedNumber: 'Soft'
    }),
  ).toMatchObject({
    status: 'failure',
    message: 'No CyanView Studio window is open. Open the project in Studio, then press again.',
  })

  // A row missing a cell, or with nothing to change, never reaches Studio.
  const sent = studio.commands.length
  expect(
    await press(instance, { actionType: 'apply-power-grade', 'module.feed': '1' }),
  ).toMatchObject({ status: 'failure', message: 'Enter the Power Grade in Value' })
  expect(
    await press(instance, { actionType: 'node-on', feedNumber: '' }),
  ).toMatchObject({ status: 'failure', message: 'Enter the node in Value' })
  expect(studio.commands).toHaveLength(sent)

  // Studio answered each time, so the connection is still up and the next press runs.
  studio.studioOpen = true
  expect(
    await press(instance, { actionType: 'unlock-panels' }),
  ).toMatchObject({ status: 'success' })
})

it('knows every list as soon as Studio is online, and keeps it when Studio goes away', async () => {
  const { studio, instance } = await start()
  const list = async (provider: string, draft: Record<string, unknown> = {}, search = '') => {
    const query: ModuleChoiceQuery = {
      version: 2,
      provider,
      draft: draft as ModuleChoiceQuery['draft'],
      search,
      cursor: null,
      limit: 50,
      requestRevision: 0,
    }
    const page = await instance.discoverChoices!(query, { signal: execution.signal })
    return page.choices
  }

  // Coming online, the module reads the project and each feed's nodes once.
  await vi.waitFor(() => {
    expect(studio.requests).toContain('GET /api/v1/feeds/id%3A153/nodes')
  })
  expect(studio.requests.filter((request) => request.startsWith('GET /api/v1/'))).toEqual([
    'GET /api/v1/state',
    'GET /api/v1/feeds/id%3A152/nodes',
    'GET /api/v1/feeds/id%3A153/nodes',
  ])

  expect(await list('feeds')).toEqual([
    { id: '1', label: '1 — Feed 1' },
    { id: '2', label: '2 — Feed 2' },
  ])
  expect(await list('power-grades')).toEqual([
    { id: 'SLOG3', label: 'SLOG3' },
    { id: 'Rec709', label: 'Rec709' },
  ])
  expect(await list('fx-presets', {}, 'pun')).toEqual([{ id: 'Punch', label: '2 — Punch' }])
  const feedOne = [
    { id: 'SLOG 3', label: '1 — SLOG 3' },
    { id: 'Grade', label: '2 — Grade' },
    { id: 'ODT', label: '3 — ODT' },
  ]
  expect(await list('nodes', { 'module.feed': 'camera:cam1' })).toEqual(feedOne)
  // With no Feed, the list is the nodes of the feed open in Studio.
  expect(await list('nodes')).toEqual(feedOne)

  // The Value cell lists what its row's action takes.
  expect(await list('values', { actionType: 'select-feed-number' })).toEqual(await list('feeds'))
  expect(await list('values', { actionType: 'select-feed-id' })).toEqual([
    { id: '152', label: '152 — 1 — Feed 1' },
    { id: '153', label: '153 — 2 — Feed 2' },
  ])
  expect(await list('values', { actionType: 'select-feed' })).toEqual([
    { id: 'cam1', label: 'cam1 — 1 — Feed 1' },
  ])
  expect(await list('values', { actionType: 'apply-power-grade' })).toEqual(
    await list('power-grades'),
  )
  expect(await list('values', { actionType: 'apply-fx-preset' })).toEqual(await list('fx-presets'))
  for (const actionType of ['node-on', 'node-off', 'node-toggle', 'select-node'])
    expect(await list('values', { actionType, 'module.feed': '1' })).toEqual(feedOne)
  expect(await list('values', { actionType: 'fade-on' })).toEqual([])
  expect(await list('values', { actionType: 'lock-panels' })).toEqual([])
  expect(studio.commands).toEqual([])

  // Studio goes away: the lists still open, as they were last read.
  await studio.close()
  expect(await list('feeds', {}, '2')).toEqual([{ id: '2', label: '2 — Feed 2' }])
  expect(await list('nodes', { 'module.feed': 2 })).toHaveLength(3)
})

describe('the lists kept in memory', () => {
  const project = (overrides: Partial<CyanViewStudioCatalog> = {}): CyanViewStudioCatalog => ({
    studioOpen: true,
    selectedFeed: 1,
    feeds: [
      { id: 152, number: 1, name: 'Feed 1', cameraId: 'cam1' },
      { id: 153, number: 2, name: 'Feed 2', cameraId: null },
    ],
    powerGrades: [{ id: 70, name: 'SLOG3' }],
    fxPresets: [],
    ...overrides,
  })
  const node = (number: number, name: string) => ({
    id: String(number),
    number,
    name,
    enabled: true,
  })
  const setup = () => {
    let time = 0
    let release = () => {}
    const catalog = vi.fn<CyanViewStudioConnectionManagerContract['catalog']>(() =>
      Promise.resolve(project()),
    )
    const nodes = vi.fn<CyanViewStudioConnectionManagerContract['nodes']>(() =>
      Promise.resolve([node(1, 'Grade')]),
    )
    // The wait for Studio ends only when a test says so: `slow()` stands for 50 ms passing.
    const lists = cyanViewStudioChoiceLists(
      { catalog, nodes },
      {
        now: () => time,
        wait: () =>
          new Promise<void>((resolve) => {
            release = resolve
          }),
      },
    )
    return {
      catalog,
      nodes,
      lists,
      list: (provider: string, draft: Record<string, unknown> = {}) =>
        lists.list('c', provider, draft),
      later: (ms: number) => {
        time += ms
      },
      slow: () => {
        release()
      },
    }
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
  const pending = <TValue>() => {
    let resolve!: (value: TValue) => void
    const promise = new Promise<TValue>((done) => {
      resolve = done
    })
    return { promise, resolve }
  }

  it('reads Studio each time a list opens, and once for a burst of typing', async () => {
    const { catalog, list, later } = setup()
    expect(await list('power-grades')).toEqual([{ id: 'SLOG3', label: 'SLOG3' }])
    later(249)
    await list('power-grades')
    await list('feeds')
    expect(catalog).toHaveBeenCalledOnce()

    // A Power Grade saved in Studio is in the very next list opened, with nothing old first.
    catalog.mockResolvedValue(project({ powerGrades: [{ id: 71, name: 'Rec709' }] }))
    later(1)
    expect(await list('power-grades')).toEqual([{ id: 'Rec709', label: 'Rec709' }])
    expect(catalog).toHaveBeenCalledTimes(2)
  })

  it('opens with the last list when Studio is slow, and has the new one next time', async () => {
    const { catalog, list, later, slow } = setup()
    await list('power-grades')
    const answer = pending<CyanViewStudioCatalog>()
    catalog.mockReturnValueOnce(answer.promise)
    later(250)
    const opened = list('power-grades')
    slow()
    expect(await opened).toEqual([{ id: 'SLOG3', label: 'SLOG3' }])

    // The read went on, and an open list asked again shows what it brought.
    answer.resolve(project({ powerGrades: [{ id: 71, name: 'Rec709' }] }))
    await settle()
    expect(await list('power-grades')).toEqual([{ id: 'Rec709', label: 'Rec709' }])
    expect(catalog).toHaveBeenCalledTimes(2)
  })

  it('keeps the last list when Studio does not answer, and says why only with none', async () => {
    const { catalog, list, later } = setup()
    catalog.mockRejectedValueOnce(new CyanViewStudioConnectionError('cyanview_timeout', 'x'))
    await expect(list('feeds')).rejects.toThrow('CyanView Studio is offline')
    expect(await list('feeds')).toHaveLength(2)

    catalog.mockRejectedValue(new CyanViewStudioConnectionError('cyanview_unavailable', 'x'))
    later(5_000)
    expect(await list('feeds')).toHaveLength(2)
    later(250)
    expect(await list('feeds')).toHaveLength(2)
    expect(catalog).toHaveBeenCalledTimes(4)
  })

  it('reads a feed’s nodes once, however the row names the feed', async () => {
    const { nodes, list } = setup()
    const answers = await Promise.all([
      list('nodes', { 'module.feed': '1' }),
      list('nodes', { 'module.feed': 1 }),
      list('nodes', { 'module.feed': 'camera:cam1' }),
      list('nodes', { 'module.feed': 'id:152' }),
      list('nodes', {}),
    ])
    expect(new Set(answers.map((answer) => JSON.stringify(answer))).size).toBe(1)
    expect(nodes.mock.calls).toEqual([['c', 'id:152']])
    await list('nodes', { 'module.feed': 'camera:other' })
    expect(nodes.mock.calls.at(-1)).toEqual(['c', 'camera:other'])
  })

  it('warms every list, and reads it fresh after a change', async () => {
    const { catalog, nodes, lists, list } = setup()
    await lists.warm('c')
    expect(catalog).toHaveBeenCalledOnce()
    expect(nodes.mock.calls).toEqual([
      ['c', 'id:152'],
      ['c', 'id:153'],
    ])
    await list('nodes', { 'module.feed': '2' })
    await list('fx-presets')
    expect(catalog).toHaveBeenCalledOnce()
    expect(nodes).toHaveBeenCalledTimes(2)

    // A Power Grade renamed the nodes: the next list opened already has the new names.
    nodes.mockResolvedValue([node(1, 'Primaries')])
    lists.stale()
    expect(await list('nodes', { 'module.feed': '2' })).toEqual([
      { id: 'Primaries', label: '1 — Primaries' },
    ])
  })

  it('makes one choice per name and leaves out lists it does not have', async () => {
    const { catalog, list } = setup()
    catalog.mockResolvedValue(
      project({
        powerGrades: [
          { id: 1, name: 'Look' },
          { id: 2, name: 'look' },
          { id: 3, name: '' },
        ],
        fxPresets: [{ number: 4, name: '' }],
      }),
    )
    // Two Power Grades of one name are one choice, and one with no name cannot be picked.
    expect(await list('power-grades')).toEqual([{ id: 'Look', label: 'Look' }])
    expect(await list('fx-presets')).toEqual([{ id: '4', label: '4' }])
    await expect(list('macros')).rejects.toThrow('not one CyanView Studio provides')
  })
})

it('keeps a panel lock or fade row configured, and a blank feed row unconfigured', () => {
  const blank = { feedNumber: null, feedId: null, cameraId: null }
  for (const actionType of ['lock-panels', 'toggle-panels', 'fade-on', 'fade-toggle'])
    expect(moduleMatrixMatches(matrix.inactiveWhen, { ...blank, actionType })).toBe(false)
  expect(
    moduleMatrixMatches(matrix.inactiveWhen, { ...blank, actionType: 'select-feed-number' }),
  ).toBe(true)
  expect(moduleMatrixMatches(matrix.inactiveWhen, { ...blank, actionType: '' })).toBe(true)
})

it('asks for each action\'s value in the one Value cell', () => {
  const value = matrix.fields.find((field) => field.id === 'feedNumber')!
  const feed = matrix.fields.find((field) => field.id === 'module.feed')!
  const shape = (actionType: string) => {
    const field = resolveModuleMatrixField(value, { actionType })
    const enabled = moduleMatrixMatches(field.enabledWhen ?? [], { actionType })
    return enabled ? `${field.label} ${field.type} ${field.required ? 'required' : 'optional'}` : 'none'
  }
  expect(value.label).toBe('Value')
  expect(shape('select-feed-number')).toBe('Value number optional')
  expect(shape('select-feed-id')).toBe('Value number optional')
  expect(shape("select-feed")).toBe("Value text optional")
  for (const actionType of ['apply-power-grade', 'apply-fx-preset', 'node-on', 'node-off', 'node-toggle', 'select-node'])
    expect([shape(actionType), moduleMatrixMatches(feed.enabledWhen ?? [], { actionType })]).toEqual([
      'Value text required',
      true,
    ])
  expect(shape('fade-off')).toBe('Value number optional')
  expect(shape('unlock-panels')).toBe('none')
  expect(moduleMatrixMatches(feed.enabledWhen ?? [], { actionType: 'select-feed-number' })).toBe(false)
  // The cells older rows kept a feed ID or camera ID in stay readable but out of sight.
  expect(
    matrix.fields.filter((field) => field.hidden).map((field) => field.id),
  ).toEqual(['feedId', 'cameraId'])
})
