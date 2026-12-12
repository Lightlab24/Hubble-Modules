import type { VideohubClient } from '@hubble/protocol-videohub'
import type { RouterNameChange, RouterNameEntry } from '@hubble/router-runtime/router-names'
import type { SingleLevelNamesClient } from '@hubble/router-runtime/single-level-names'

/**
 * A Videohub's labels for the Names tab. Labels are written with the protocol's own INPUT LABELS and
 * OUTPUT LABELS blocks, which every client then hears; each is read back before the next. Not yet
 * tried on a Videohub: only on the simulator and the protocol's fake server.
 */
export class VideohubNames implements SingleLevelNamesClient {
  constructor(private readonly client: VideohubClient) {}

  nameEntries(): {
    readonly sources: readonly RouterNameEntry[]
    readonly destinations: readonly RouterNameEntry[]
  } | null {
    const snapshot = this.client.snapshot()
    if (snapshot.phase !== 'connected') return null
    const entries = (labels: typeof snapshot.sources): RouterNameEntry[] =>
      labels.map(({ address, name }) => ({ address, name, description: '' }))
    return { sources: entries(snapshot.sources), destinations: entries(snapshot.destinations) }
  }

  async writeNames(changes: readonly RouterNameChange[], signal?: AbortSignal): Promise<void> {
    for (const change of changes) {
      signal?.throwIfAborted()
      if (change.name === undefined) continue
      const where = `${change.kind === 'source' ? 'Input' : 'Output'} ${String(change.address)}`
      try {
        await this.client.setLabels(change.kind === 'source' ? 'input' : 'output', [
          { address: change.address, name: change.name },
        ])
      } catch (error) {
        throw new Error(
          `The Videohub refused the label for ${where}: ${error instanceof Error ? error.message : String(error)}`,
          { cause: error },
        )
      }
    }
    // The Videohub sends the new labels after its ACK; reading them settles what it kept.
    await this.client.refreshNames()
    const now = this.nameEntries()
    for (const change of changes) {
      if (change.name === undefined) continue
      const list = change.kind === 'source' ? now?.sources : now?.destinations
      const kept = list?.find((entry) => entry.address === change.address)?.name
      if (kept !== change.name)
        throw new Error(
          `The Videohub kept ${change.kind === 'source' ? 'Input' : 'Output'} ${String(change.address)} as ${kept === undefined ? 'nothing' : `"${kept}"`}`,
        )
    }
  }

  refreshNames(): Promise<void> {
    return this.client.refreshNames()
  }
}
