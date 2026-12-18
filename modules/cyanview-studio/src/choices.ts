import type { ModuleChoice } from '@hubble/module-sdk'
import {
  CyanViewStudioConnectionError,
  resolveCyanViewStudioFeed,
  type CyanViewStudioConnectionManagerContract,
} from './cyanview-studio-connection-manager.js'

/**
 * What a Matrix cell's list offers, read from Studio when the list opens. A pick saves what
 * Studio takes as a reference: a feed's number, and a name for everything else.
 */
export async function cyanViewStudioChoices(
  manager: Pick<CyanViewStudioConnectionManagerContract, 'catalog' | 'nodes'>,
  connectionId: string,
  provider: string,
  draft: Readonly<Record<string, unknown>>,
): Promise<readonly ModuleChoice[]> {
  try {
    if (provider === 'nodes') {
      // The nodes of the feed the row names, or with none named, of the feed open in Studio.
      const feed = draft['module.feed']
      const reference =
        typeof feed === 'number' ? String(feed) : typeof feed === 'string' ? feed.trim() : ''
      const target = await resolveCyanViewStudioFeed(
        () => manager.catalog(connectionId),
        reference === '' ? null : reference,
      )
      return named(await manager.nodes(connectionId, target))
    }
    const catalog = await manager.catalog(connectionId)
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

/**
 * The same lists, from reads of Studio that are each kept for a moment. Hubble asks again for
 * every key typed into a cell, and the answer to all of them is one read. A failed read is not
 * kept.
 */
export function cyanViewStudioChoiceLists(
  manager: Pick<CyanViewStudioConnectionManagerContract, 'catalog' | 'nodes'>,
  holdMs = 2_000,
  now: () => number = Date.now,
): (
  connectionId: string,
  provider: string,
  draft: Readonly<Record<string, unknown>>,
) => Promise<readonly ModuleChoice[]> {
  const held = new Map<string, { readAt: number; value: Promise<unknown> }>()
  const kept = <TValue>(key: string, read: () => Promise<TValue>): Promise<TValue> => {
    for (const [other, entry] of held) if (now() - entry.readAt >= holdMs) held.delete(other)
    const current = held.get(key)
    if (current) return current.value as Promise<TValue>
    const value = read()
    held.set(key, { readAt: now(), value })
    value.catch(() => {
      if (held.get(key)?.value === value) held.delete(key)
    })
    return value
  }
  return (connectionId, provider, draft) =>
    cyanViewStudioChoices(
      {
        catalog: (id) => kept(JSON.stringify([id]), () => manager.catalog(id)),
        nodes: (id, feed) => kept(JSON.stringify([id, feed]), () => manager.nodes(id, feed)),
      },
      connectionId,
      provider,
      draft,
    )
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
