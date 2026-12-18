import {
  ModuleFeedbackSchema,
  hostSupports,
  moduleFeedbackKey,
  moduleMatrixColumnActionId,
  type ModuleFeedback,
  type ModuleFeedbackSubscription,
} from '@hubble/module-sdk'
import { feedId } from './choices.js'
import { cyanViewStudioRow } from './matrix.js'
import {
  findCyanViewStudioNode,
  type CyanViewStudioConnectionManagerContract,
} from './cyanview-studio-connection-manager.js'
import type {
  CyanViewStudioCatalog,
  CyanViewStudioFade,
  CyanViewStudioNode,
} from './cyanview-studio-http-client.js'

/** The states a key can show, as the matrix's triggers name them. */
export const STUDIO_TRIGGERS = {
  nodeOn: 'node-on',
  nodeOff: 'node-off',
  nodeSelected: 'node-selected',
  selectedNode: 'selected-node',
  panelsLocked: 'panels-locked',
  fadeOn: 'fade-on',
  gradeApplied: 'grade-applied',
  feedOpen: 'feed-open',
} as const

/** What Studio was last seen to hold. Null parts were not read, or could not be. */
export interface CyanViewStudioObservation {
  readonly observedAt: string | null
  readonly catalog: CyanViewStudioCatalog | null
  readonly fade: CyanViewStudioFade | null
  /** Node lists by the feed's `id:` (or the reference Studio was asked with). */
  readonly nodes: ReadonlyMap<string, readonly CyanViewStudioNode[] | null>
}

type Values = Readonly<Record<string, unknown>>
type RowFeedback = Pick<ModuleFeedback, 'state' | 'observedAt' | 'appearance'>

const NOTHING: RowFeedback = { state: 'inactive', observedAt: null, appearance: { triggers: [] } }
const UNKNOWN: RowFeedback = { state: 'unavailable', observedAt: null, appearance: { triggers: [] } }

const NODE_ACTIONS = new Set(['node-on', 'node-off', 'node-toggle', 'select-node'])
const FADE_ACTIONS = new Set(['fade-on', 'fade-off', 'fade-toggle'])
const PANEL_ACTIONS = new Set(['lock-panels', 'unlock-panels', 'toggle-panels'])

function text(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'string' && value.trim() !== '') return value.trim()
  return null
}

/** The feed a row acts on, as the key the observation keeps its nodes under. Null: none known. */
function rowFeed(values: Values, catalog: CyanViewStudioCatalog): string | null {
  const reference = text(cyanViewStudioRow(values).feed)
  if (reference !== null) return feedId(catalog, reference)
  const open = catalog.feeds.find((feed) => feed.number === catalog.selectedFeed)
  return open === undefined ? null : `id:${String(open.id)}`
}

/**
 * What one row's key shows, from what Studio holds now. A row Studio reports nothing for lights
 * nothing; a row whose node, feed or grade can't be found, or a Studio that isn't answering,
 * lights nothing either and says it is unknown.
 */
export function cyanViewStudioRowFeedback(
  values: Values,
  observation: CyanViewStudioObservation,
): RowFeedback {
  const row = cyanViewStudioRow(values)
  const action = row.action
  const { catalog } = observation
  const lit = (...triggers: string[]): RowFeedback => ({
    state: triggers.length > 0 ? 'active' : 'inactive',
    observedAt: observation.observedAt,
    appearance: { triggers },
  })
  if (action === null || action === 'apply-fx-preset') return NOTHING
  if (catalog === null) return UNKNOWN

  if (FADE_ACTIONS.has(action))
    return observation.fade === null
      ? UNKNOWN
      : lit(...(observation.fade.enabled ? [STUDIO_TRIGGERS.fadeOn] : []))
  if (PANEL_ACTIONS.has(action))
    return catalog.panelsLocked === null || catalog.panelsLocked === undefined
      ? UNKNOWN
      : lit(...(catalog.panelsLocked ? [STUDIO_TRIGGERS.panelsLocked] : []))

  const value = text(row.value)
  if (action.startsWith('select-feed')) {
    const feed =
      value === null
        ? undefined
        : action === 'select-feed-number'
          ? catalog.feeds.find((item) => String(item.number) === value)
          : action === 'select-feed-id'
            ? catalog.feeds.find((item) => String(item.id) === value)
            : catalog.feeds.find((item) => item.cameraId === value)
    if (feed === undefined) return UNKNOWN
    return lit(...(feed.number === catalog.selectedFeed ? [STUDIO_TRIGGERS.feedOpen] : []))
  }

  const target = rowFeed(values, catalog)
  if (target === null) return UNKNOWN

  if (action === 'apply-power-grade') {
    const feed = catalog.feeds.find((item) => `id:${String(item.id)}` === target)
    if (value === null || feed === undefined || feed.powerGrade === undefined) return UNKNOWN
    // Studio takes a grade by name or by id; it reports the last one by name.
    const name = /^[0-9]+$/u.test(value)
      ? (catalog.powerGrades.find((grade) => grade.id === Number(value))?.name ?? value)
      : value
    const applied =
      feed.powerGrade !== null &&
      feed.powerGrade.toLocaleLowerCase('en-US') === name.toLocaleLowerCase('en-US')
    return lit(...(applied ? [STUDIO_TRIGGERS.gradeApplied] : []))
  }

  // A node row: its node as Studio has it now.
  const nodes = observation.nodes.get(target)
  const node = value === null || !nodes ? undefined : findCyanViewStudioNode(nodes, value)
  if (node === undefined) return UNKNOWN
  if (action === 'select-node') return lit(...(node.selected ? [STUDIO_TRIGGERS.selectedNode] : []))
  return lit(
    node.enabled ? STUDIO_TRIGGERS.nodeOn : STUDIO_TRIGGERS.nodeOff,
    ...(node.selected ? [STUDIO_TRIGGERS.nodeSelected] : []),
  )
}

/** What the lane's footer says: the open feed, and the panels when they are locked. */
export function cyanViewStudioLane(observation: CyanViewStudioObservation): {
  summary?: string
  warning?: string
} | null {
  const { catalog } = observation
  if (catalog === null) return { warning: 'CyanView Studio is not answering' }
  if (!catalog.studioOpen) return { warning: 'No CyanView Studio window is open' }
  const open = catalog.feeds.find((feed) => feed.number === catalog.selectedFeed)
  const parts = [
    open === undefined
      ? 'No feed open'
      : `Open feed: ${String(open.number)}${open.name.trim() === '' ? '' : ` — ${open.name.trim()}`}`,
    ...(catalog.panelsLocked === true ? ['Panels locked'] : []),
  ]
  return { summary: Array.from(parts.join(' · ')).slice(0, 80).join('') }
}

export interface CyanViewStudioFeedbackOptions {
  /** How often Studio is read while keys follow it. */
  readonly intervalMs?: number
  /** How often it is read while Studio is not answering. */
  readonly offlineIntervalMs?: number
  readonly now?: () => Date
  readonly hostFeatures?: readonly string[] | undefined
}

/**
 * Follows Studio for the keys that show it. Studio's API cannot say when something changes, so
 * while any key follows it, Studio is read every `intervalMs`: its state, the fade when a key
 * shows it, and the nodes of each feed a key shows a node of. A key is published again only when
 * what it shows changes. Reading never sends a command.
 */
export class CyanViewStudioFeedback {
  readonly #reads: Pick<CyanViewStudioConnectionManagerContract, 'catalog' | 'nodes' | 'fade'>
  readonly #connectionId: () => string | null
  readonly #publish: (feedback: ModuleFeedback) => void
  readonly #intervalMs: number
  readonly #offlineIntervalMs: number
  readonly #now: () => Date
  readonly #hostFeatures: readonly string[] | undefined
  #rows: readonly ModuleFeedbackSubscription[] = []
  #observation: CyanViewStudioObservation = { observedAt: null, catalog: null, fade: null, nodes: new Map() }
  #published = new Map<string, string>()
  #timer: ReturnType<typeof setTimeout> | undefined
  #reading: Promise<void> | null = null
  #again = false
  #stopped = false

  constructor(
    reads: Pick<CyanViewStudioConnectionManagerContract, 'catalog' | 'nodes' | 'fade'>,
    connectionId: () => string | null,
    publish: (feedback: ModuleFeedback) => void,
    options: CyanViewStudioFeedbackOptions = {},
  ) {
    this.#reads = reads
    this.#connectionId = connectionId
    this.#publish = publish
    this.#intervalMs = options.intervalMs ?? 500
    this.#offlineIntervalMs = options.offlineIntervalMs ?? 2_000
    this.#now = options.now ?? (() => new Date())
    this.#hostFeatures = options.hostFeatures
  }

  /**
   * The keys that follow Studio now. Replaces the last set, shows what is known, then reads;
   * the promise settles once that read is shown.
   */
  watch(rows: readonly ModuleFeedbackSubscription[]): Promise<void> {
    if (this.#stopped) return Promise.resolve()
    this.#rows = rows
    const keys = new Set(rows.map((row) => moduleFeedbackKey(row.id, row.fields)))
    for (const key of this.#published.keys()) if (!keys.has(key)) this.#published.delete(key)
    this.#show()
    if (rows.length === 0) {
      clearTimeout(this.#timer)
      this.#timer = undefined
      return Promise.resolve()
    }
    return this.refresh()
  }

  /** Read Studio now, as after a command: what it changed shows without waiting for the next read. */
  refresh(): Promise<void> {
    if (this.#stopped || this.#rows.length === 0) return Promise.resolve()
    if (this.#reading !== null) {
      this.#again = true
      return this.#reading
    }
    clearTimeout(this.#timer)
    this.#reading = this.#read().finally(() => {
      this.#reading = null
      if (this.#again) {
        this.#again = false
        void this.refresh()
        return
      }
      this.#schedule()
    })
    return this.#reading
  }

  stop(): void {
    this.#stopped = true
    clearTimeout(this.#timer)
    this.#rows = []
  }

  get observation(): CyanViewStudioObservation {
    return this.#observation
  }

  #schedule(): void {
    if (this.#stopped || this.#rows.length === 0) return
    const delay = this.#observation.catalog === null ? this.#offlineIntervalMs : this.#intervalMs
    this.#timer = setTimeout(() => {
      void this.refresh()
    }, delay)
    this.#timer.unref?.()
  }

  async #read(): Promise<void> {
    const connectionId = this.#connectionId()
    const values = this.#rows.map((row) => rowValues(row))
    let catalog: CyanViewStudioCatalog | null = null
    let fade: CyanViewStudioFade | null = null
    const nodes = new Map<string, readonly CyanViewStudioNode[] | null>()
    if (connectionId !== null) {
      try {
        catalog = await this.#reads.catalog(connectionId)
      } catch {
        catalog = null
      }
      if (catalog !== null) {
        const known = catalog
        const feeds = new Set(
          values
            .filter((row) => NODE_ACTIONS.has(String(row.actionType)))
            .map((row) => rowFeed(row, known))
            .filter((feed): feed is string => feed !== null),
        )
        const wantsFade = values.some((row) => FADE_ACTIONS.has(String(row.actionType)))
        await Promise.all([
          wantsFade
            ? this.#reads.fade(connectionId).then(
                (value) => {
                  fade = value
                },
                () => undefined,
              )
            : Promise.resolve(),
          ...[...feeds].map((feed) =>
            this.#reads.nodes(connectionId, feed).then(
              (list) => {
                nodes.set(feed, list)
              },
              () => {
                nodes.set(feed, null)
              },
            ),
          ),
        ])
      }
    }
    if (this.#stopped) return
    this.#observation = {
      observedAt: catalog === null ? null : this.#now().toISOString(),
      catalog,
      fade,
      nodes,
    }
    this.#show()
  }

  /** Publishes each key whose look changed since it was last published. */
  #show(): void {
    const lanes = hostSupports({ hostFeatures: this.#hostFeatures }, 'module-matrix-summary-v1')
    for (const row of this.#rows) {
      const fields = row.fields
      const column =
        typeof fields.actionColumnId === 'string' &&
        fields.actionId === moduleMatrixColumnActionId(fields.actionColumnId)
      const look: RowFeedback = column
        ? {
            state: 'inactive',
            observedAt: this.#observation.observedAt,
            // An older Hubble refuses `lane`, so it is sent only to one that has lanes.
            appearance: lanes ? { lane: cyanViewStudioLane(this.#observation) } : {},
          }
        : cyanViewStudioRowFeedback(rowValues(row), this.#observation)
      const key = moduleFeedbackKey(row.id, row.fields)
      // The time of the read alone is no change: a key is sent again only when it looks different.
      const seen = JSON.stringify([look.state, look.appearance])
      if (this.#published.get(key) === seen) continue
      // A key that shows something known, even that there is nothing to light, says when.
      const observedAt =
        look.state === 'unavailable' ? null : (look.observedAt ?? this.#now().toISOString())
      const parsed = ModuleFeedbackSchema.safeParse({ ...row, ...look, observedAt })
      if (!parsed.success) continue
      this.#published.set(key, seen)
      this.#publish(parsed.data)
    }
  }
}

function rowValues(row: ModuleFeedbackSubscription): Values {
  const values = row.fields.values
  return typeof values === 'object' && values !== null && !Array.isArray(values)
    ? (values as Values)
    : {}
}
