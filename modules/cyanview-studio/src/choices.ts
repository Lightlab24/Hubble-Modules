import type { ModuleChoice } from '@hubble/module-sdk'
import {
  CyanViewStudioConnectionError,
  resolveCyanViewStudioFeed,
  type CyanViewStudioConnectionManagerContract,
} from './cyanview-studio-connection-manager.js'
import type { CyanViewStudioCatalog, CyanViewStudioNode } from './cyanview-studio-http-client.js'
import { VALUE_LISTS, type CyanViewStudioRowAction } from './matrix.js'

type Reads = Pick<CyanViewStudioConnectionManagerContract, 'catalog' | 'nodes'>

/** What the lists are built from: Studio's project, and one feed's nodes. */
export interface CyanViewStudioChoiceSource {
  catalog(): Promise<CyanViewStudioCatalog>
  /** The nodes of the feed a row names, or with none named, of the feed open in Studio. */
  nodes(feed: string | null): Promise<readonly CyanViewStudioNode[]>
}

/**
 * What a Matrix cell's list offers. A pick saves what Studio takes as a reference: a feed's
 * number, and a name for everything else.
 */
export async function cyanViewStudioChoices(
  source: CyanViewStudioChoiceSource,
  provider: string,
  draft: Readonly<Record<string, unknown>>,
): Promise<readonly ModuleChoice[]> {
  // The Value cell lists what its row's action takes; an action with no list offers none.
  if (provider === 'values') {
    const list = VALUE_LISTS[draft.actionType as CyanViewStudioRowAction]
    if (list === undefined) return []
    provider = list
  }
  try {
    if (provider === 'nodes') {
      const feed = draft['module.feed']
      const reference =
        typeof feed === 'number' ? String(feed) : typeof feed === 'string' ? feed.trim() : ''
      return named(await source.nodes(reference === '' ? null : reference))
    }
    const catalog = await source.catalog()
    if (provider === 'feeds')
      return [...catalog.feeds]
        .sort((left, right) => left.number - right.number)
        .map((feed) => choice(String(feed.number), numbered(feed.number, feed.name)))
    if (provider === 'feed-ids')
      return [...catalog.feeds]
        .sort((left, right) => left.number - right.number)
        .map((feed) =>
          choice(String(feed.id), `${String(feed.id)} — ${numbered(feed.number, feed.name)}`),
        )
    if (provider === 'camera-ids')
      return [...catalog.feeds]
        .sort((left, right) => left.number - right.number)
        .filter((feed) => typeof feed.cameraId === 'string' && feed.cameraId.trim() !== '')
        .map((feed) =>
          choice(String(feed.cameraId), `${String(feed.cameraId)} — ${numbered(feed.number, feed.name)}`),
        )
    if (provider === 'power-grades')
      return named(catalog.powerGrades.map((grade) => ({ name: grade.name, number: null })))
    if (provider === 'fx-presets') return named(catalog.fxPresets)
  } catch (error: unknown) {
    // Offline is not "nothing matches": say so, where the list would be.
    if (
      error instanceof CyanViewStudioConnectionError &&
      (error.code === 'cyanview_unavailable' ||
        error.code === 'cyanview_timeout' ||
        error.code === 'cyanview_unconfigured')
    )
      throw new Error('CyanView Studio is offline. Type the name or number, or open Studio.')
    throw error
  }
  throw new Error('This list is not one CyanView Studio provides. Update the module.')
}

export interface CyanViewStudioChoiceLists {
  /** A cell's list, read from Studio, or the last one known when Studio is slow to answer. */
  list(
    connectionId: string,
    provider: string,
    draft: Readonly<Record<string, unknown>>,
  ): Promise<readonly ModuleChoice[]>
  /** Reads the project and every feed's nodes now, so the first list opened is already known. */
  warm(connectionId: string): Promise<void>
  /** After a change in Studio, such as a Power Grade: everything is read again on its next use. */
  stale(): void
}

export interface CyanViewStudioChoiceTiming {
  /** A read this recent answers again without asking Studio: typing asks once per key. */
  readonly reuseMs: number
  /** How long a list waits for Studio before it shows the last one known instead. */
  readonly waitMs: number
  readonly now: () => number
  readonly wait: (ms: number) => Promise<void>
}

const TIMING: CyanViewStudioChoiceTiming = {
  reuseMs: 250,
  waitMs: 50,
  now: Date.now,
  wait: (ms) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms).unref?.()
    }),
}

/**
 * The lists, read from Studio each time one opens. Studio normally answers in a few
 * milliseconds, inside the time Hubble takes to draw the list, so it is drawn once and current.
 * When Studio takes longer than `waitMs`, the list opens with the last one read instead, and the
 * read goes on: Hubble asks an open list again every few seconds and redraws it only if it
 * changed. A failed read keeps the last list; with none yet, the list says why.
 */
export function cyanViewStudioChoiceLists(
  reads: Reads,
  timing: Partial<CyanViewStudioChoiceTiming> = {},
  limit = 256,
): CyanViewStudioChoiceLists {
  const { reuseMs, waitMs, now, wait } = { ...TIMING, ...timing }
  const known = new LastKnown(reuseMs, now, limit)
  const source = (connectionId: string): CyanViewStudioChoiceSource => {
    // One wait for the whole list, however many reads it takes.
    let deadline: Promise<void> | null = null
    const cap = () => (deadline ??= wait(waitMs))
    const catalog = () =>
      known.get(
        JSON.stringify(['catalog', connectionId]),
        () => reads.catalog(connectionId),
        cap,
      )
    return {
      catalog,
      // A feed is kept under its id, whichever way the row names it, so "1", "camera:cam1" and
      // an empty Feed on the same feed share one list.
      nodes: async (feed) => {
        const target =
          feed === null
            ? await resolveCyanViewStudioFeed(catalog, null)
            : feedId(await catalog().catch(() => null), feed)
        return known.get(
          JSON.stringify(['nodes', connectionId, target]),
          () => reads.nodes(connectionId, target),
          cap,
        )
      },
    }
  }
  return {
    list: (connectionId, provider, draft) =>
      cyanViewStudioChoices(source(connectionId), provider, draft),
    async warm(connectionId) {
      try {
        const project = await known.read(JSON.stringify(['catalog', connectionId]), () =>
          reads.catalog(connectionId),
        )
        // One feed at a time: a project with many feeds is a short run of small reads.
        for (const feed of project.feeds) {
          const target = `id:${String(feed.id)}`
          await known
            .read(JSON.stringify(['nodes', connectionId, target]), () =>
              reads.nodes(connectionId, target),
            )
            .catch(() => undefined)
        }
      } catch {
        // Nothing to warm with; the first list opened reads Studio and says what went wrong.
      }
    },
    stale: () => {
      known.stale()
    },
  }
}

/** A feed reference as its `id:`, when the project knows the feed. Otherwise as written. */
export function feedId(catalog: CyanViewStudioCatalog | null, reference: string): string {
  const text = reference.trim()
  if (text.startsWith('id:')) return `id:${text.slice(3).trim()}`
  const feed = /^[0-9]+$/u.test(text)
    ? catalog?.feeds.find((item) => item.number === Number(text))
    : text.startsWith('camera:')
      ? catalog?.feeds.find((item) => item.cameraId === text.slice(7))
      : undefined
  return feed === undefined ? text : `id:${String(feed.id)}`
}

/** The last answer to each read, with the read in flight for it, if any. */
class LastKnown {
  readonly #entries = new Map<
    string,
    { known: boolean; value: unknown; readAt: number; reading: Promise<unknown> | null }
  >()

  constructor(
    private readonly reuseMs: number,
    private readonly now: () => number,
    private readonly limit: number,
  ) {}

  /**
   * A fresh answer from Studio. A read from the last `reuseMs` answers again without asking.
   * With an answer known, Studio has until `cap` settles; then the known answer is given and the
   * read goes on, to be there next time. The first read, or one after `stale`, with nothing
   * known, is waited for.
   */
  get<TValue>(
    key: string,
    read: () => Promise<TValue>,
    cap: () => Promise<void>,
  ): Promise<TValue> {
    const entry = this.#entries.get(key)
    if (entry?.known && this.now() - entry.readAt < this.reuseMs)
      return Promise.resolve(entry.value as TValue)
    const reading = this.read(key, read)
    if (!entry?.known) return reading
    const last = entry.value as TValue
    return Promise.race([
      // Studio did not answer: the list is the one last read.
      reading.catch(() => last),
      cap().then(() => last),
    ])
  }

  /** One read of Studio, shared by everyone who asks while it runs. */
  read<TValue>(key: string, read: () => Promise<TValue>): Promise<TValue> {
    const entry = this.#entries.get(key) ?? {
      known: false,
      value: undefined,
      readAt: Number.NEGATIVE_INFINITY,
      reading: null,
    }
    if (entry.reading !== null) return entry.reading as Promise<TValue>
    const reading = read().then(
      (value) => {
        entry.known = true
        entry.value = value
        entry.readAt = this.now()
        entry.reading = null
        return value
      },
      (error: unknown) => {
        entry.reading = null
        throw error
      },
    )
    entry.reading = reading
    // The most recently used last, so the oldest goes first when the memory is full.
    this.#entries.delete(key)
    this.#entries.set(key, entry)
    while (this.#entries.size > this.limit) this.#entries.delete(this.#entries.keys().next().value!)
    return reading
  }

  stale(): void {
    for (const entry of this.#entries.values()) entry.readAt = Number.NEGATIVE_INFINITY
  }
}

/** One choice per name, the first of each: Studio also uses the first of two equal names. */
function named(
  items: readonly Readonly<{ name: string; number: number | null }>[],
): ModuleChoice[] {
  const choices = new Map<string, ModuleChoice>()
  for (const item of items) {
    const name = item.name.trim()
    // A name too long to save, or none at all, is picked by its number.
    const id = name === '' || Array.from(name).length > 160 ? String(item.number ?? '') : name
    const key = id.toLocaleLowerCase('en-US')
    if (id === '' || choices.has(key)) continue
    choices.set(key, choice(id, item.number === null ? name : numbered(item.number, name)))
  }
  return [...choices.values()]
}

function numbered(number: number, name: string): string {
  return name.trim() === '' ? String(number) : `${String(number)} — ${name.trim()}`
}

function choice(id: string, label: string): ModuleChoice {
  return { id, label: Array.from(label).slice(0, 160).join('') }
}
