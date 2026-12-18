import type { ModuleChoice } from '@hubble/module-sdk'
import {
  CyanViewStudioConnectionError,
  resolveCyanViewStudioFeed,
  type CyanViewStudioConnectionManagerContract,
} from './cyanview-studio-connection-manager.js'
import type { CyanViewStudioCatalog, CyanViewStudioNode } from './cyanview-studio-http-client.js'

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
  /** A cell's list, at once from the last one known, read from Studio only the first time. */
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

/**
 * The lists, from the last reads of Studio kept in memory. A list opens at once with what was
 * last read; when that is older than `freshMs`, Studio is read again behind it. Hubble asks an
 * open list again every few seconds and redraws it only if it changed, so a change made in Studio
 * reaches the open list without a wait or a flicker. A failed read keeps the last list; with none
 * yet, it says why.
 */
export function cyanViewStudioChoiceLists(
  reads: Reads,
  freshMs = 1_000,
  now: () => number = Date.now,
  limit = 256,
): CyanViewStudioChoiceLists {
  const known = new LastKnown(freshMs, now, limit)
  const catalog = (connectionId: string) =>
    known.get(JSON.stringify(['catalog', connectionId]), () => reads.catalog(connectionId))
  const nodesById = (connectionId: string, feed: string) =>
    known.get(JSON.stringify(['nodes', connectionId, feed]), () =>
      reads.nodes(connectionId, feed),
    )
  const source = (connectionId: string): CyanViewStudioChoiceSource => ({
    catalog: () => catalog(connectionId),
    // A feed is kept under its id, whichever way the row names it, so "1", "camera:cam1" and an
    // empty Feed on the same feed share one list.
    nodes: async (feed) => {
      const project = () => catalog(connectionId)
      const target =
        feed === null
          ? await resolveCyanViewStudioFeed(project, null)
          : feedId(await project().catch(() => null), feed)
      return nodesById(connectionId, target)
    },
  })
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
function feedId(catalog: CyanViewStudioCatalog | null, reference: string): string {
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
    private readonly freshMs: number,
    private readonly now: () => number,
    private readonly limit: number,
  ) {}

  /** The last answer at once, read again behind it when old; the first read is waited for. */
  get<TValue>(key: string, read: () => Promise<TValue>): Promise<TValue> {
    const entry = this.#entries.get(key)
    if (!entry?.known) return this.read(key, read)
    if (this.now() - entry.readAt >= this.freshMs)
      this.read(key, read).catch(() => {
        // Studio did not answer: the list stays as it was last read.
      })
    return Promise.resolve(entry.value as TValue)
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
