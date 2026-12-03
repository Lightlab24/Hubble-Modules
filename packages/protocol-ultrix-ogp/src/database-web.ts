/**
 * The Ultrix database over the router's own web interface (port 8080), the one DashBoard's
 * Database screen uses. Source and destination names are not edited over OGP: DashBoard posts
 * whole rows to `/source/update` and `/destination/update`. Observed on an Ultrix on
 * December 3, 2026. (The router also announces database changes on a `/dsws` WebSocket; Hubble
 * does not listen, and reads names again when asked.)
 */
export const ULTRIX_DATABASE_WEB_PORT = 8080

export type UltrixNameKind = 'source' | 'destination'

/** One source or destination as the database lists it, with only the fields a save carries. */
export interface UltrixNameRow {
  /** The database's own row identity; what a save is addressed to. */
  readonly id: number
  /** The number panels count from, zero-based on the router. */
  readonly uiId: number
  readonly name: string
  readonly description: string
  /** Fields a save must carry back unchanged (tags, tally, tallyMode, parentId). */
  readonly rest: Readonly<Record<string, string | number | boolean | null>>
}

/** Auto Save writes each edit at once; the other modes hold or refuse edits. */
export type UltrixDatabaseMode = 'auto-save' | 'protect' | 'cancel-apply' | 'multi-edit' | 'unknown'

export interface UltrixDatabaseState {
  readonly name: string | null
  readonly mode: UltrixDatabaseMode
}

/** A row with the name and description it should have after the save. */
export interface UltrixNameSave {
  readonly row: UltrixNameRow
  readonly name: string
  readonly description: string
}

export class UltrixDatabaseError extends Error {}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>

export interface UltrixDatabaseClientOptions {
  readonly host: string
  readonly port?: number
  readonly timeoutMs?: number
  /** A whole list can take seconds on a large router. */
  readonly listTimeoutMs?: number
  readonly fetch?: Fetch
}

const MODES: readonly UltrixDatabaseMode[] = ['auto-save', 'protect', 'cancel-apply', 'multi-edit']
const TALLY_MODES = ['Normal', 'Redirect', 'Routed']
const KEPT = ['parentId', 'tags', 'tally', 'tallyMode'] as const
const MAX_ROWS = 65_536
const MAX_NAME_LENGTH = 256

function plain(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseRow(value: unknown, kind: UltrixNameKind): UltrixNameRow {
  if (!plain(value)) throw new UltrixDatabaseError(`The router sent a ${kind} that is not a row`)
  const { id, uiId, name, description } = value
  if (!Number.isSafeInteger(id) || !Number.isSafeInteger(uiId) || typeof name !== 'string')
    throw new UltrixDatabaseError(`The router sent a ${kind} with no number or name`)
  const rest: Record<string, string | number | boolean | null> = {}
  for (const key of KEPT) {
    const kept = value[key]
    if (kept === null || ['string', 'number', 'boolean'].includes(typeof kept))
      rest[key] = kept as string | number | boolean | null
  }
  return Object.freeze({
    id: id as number,
    uiId: uiId as number,
    name,
    description: typeof description === 'string' ? description : '',
    rest: Object.freeze(rest),
  })
}

/** The row as DashBoard's own page posts it: tally mode by number, level mappings left out. */
function saveBody(row: UltrixNameRow, name: string, description: string): Record<string, unknown> {
  const body: Record<string, unknown> = { ...row.rest, description, id: row.id, name, uiId: row.uiId }
  if ('tallyMode' in body && typeof body.tallyMode !== 'number') {
    const index = TALLY_MODES.indexOf(String(body.tallyMode))
    body.tallyMode = index < 0 ? 0 : index
  }
  return body
}

export function assertRouterName(value: string, label: string): string {
  if (/[\u0000-\u001F\u007F\u2028\u2029]/u.test(value))
    throw new UltrixDatabaseError(`${label} must be one line`)
  if (Array.from(value).length > MAX_NAME_LENGTH)
    throw new UltrixDatabaseError(`${label} is longer than ${String(MAX_NAME_LENGTH)} characters`)
  return value
}

export class UltrixDatabaseClient {
  readonly #base: string
  readonly #timeoutMs: number
  readonly #listTimeoutMs: number
  readonly #fetch: Fetch

  constructor(options: UltrixDatabaseClientOptions) {
    const host = options.host.includes(':') && !options.host.startsWith('[') ? `[${options.host}]` : options.host
    const port = options.port ?? ULTRIX_DATABASE_WEB_PORT
    this.#base = `http://${host}:${String(port)}`
    this.#timeoutMs = options.timeoutMs ?? 5000
    this.#listTimeoutMs = options.listTimeoutMs ?? 30_000
    this.#fetch = options.fetch ?? ((input, init) => fetch(input, init))
  }

  async database(signal?: AbortSignal): Promise<UltrixDatabaseState> {
    const value = await this.#json('/database/active', undefined, signal)
    if (!plain(value)) return { name: null, mode: 'unknown' }
    const mode = typeof value.dbMode === 'number' ? MODES[value.dbMode] : undefined
    return {
      name: typeof value.activeDB === 'string' ? value.activeDB : null,
      mode: mode ?? 'unknown',
    }
  }

  async names(kind: UltrixNameKind, signal?: AbortSignal): Promise<readonly UltrixNameRow[]> {
    const value = await this.#json(
      `/${kind}/agdata?aliasSetId=0`,
      undefined,
      signal,
      this.#listTimeoutMs,
    )
    if (!Array.isArray(value)) throw new UltrixDatabaseError(`The router sent no ${kind} list`)
    if (value.length > MAX_ROWS) throw new UltrixDatabaseError(`The router lists too many ${kind}s`)
    return Object.freeze(value.map((row) => parseRow(row, kind)))
  }

  /** A few rows by their database identity: quick, where a whole list takes seconds. */
  async rowsByIds(
    kind: UltrixNameKind,
    ids: readonly number[],
    signal?: AbortSignal,
  ): Promise<readonly UltrixNameRow[]> {
    if (ids.length === 0) return []
    const value = await this.#json(
      '/logicalEnd/getByIds?',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
        body: `ids=${ids.join(',')}&aliasSetId=0&logicalEndType=${kind === 'source' ? '1' : '2'}`,
      },
      signal,
    )
    const rows = plain(value) ? value.data : null
    if (!Array.isArray(rows)) throw new UltrixDatabaseError(`The router sent no ${kind} rows`)
    return Object.freeze(rows.map((row) => parseRow(row, kind)))
  }

  /** Posts whole rows, as DashBoard's Database screen does. The caller has checked them. */
  async save(
    kind: UltrixNameKind,
    saves: readonly UltrixNameSave[],
    signal?: AbortSignal,
  ): Promise<void> {
    if (saves.length === 0) return
    await this.#request(
      `/${kind}/update`,
      {
        method: 'POST',
        // DashBoard's page sends the JSON under this content type; the router expects it.
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
        body: JSON.stringify(
          saves.map(({ row, name, description }) =>
            saveBody(
              row,
              assertRouterName(name, 'A name'),
              assertRouterName(description, 'A description'),
            ),
          ),
        ),
      },
      signal,
    )
  }

  async #json(
    path: string,
    init?: RequestInit,
    signal?: AbortSignal,
    timeoutMs = this.#timeoutMs,
  ): Promise<unknown> {
    const response = await this.#request(path, init, signal, timeoutMs)
    try {
      return (await response.json()) as unknown
    } catch {
      throw new UltrixDatabaseError("The router's database page sent an unreadable reply")
    }
  }

  async #request(
    path: string,
    init?: RequestInit,
    signal?: AbortSignal,
    timeoutMs = this.#timeoutMs,
  ): Promise<Response> {
    const timeout = AbortSignal.timeout(timeoutMs)
    let response: Response
    try {
      response = await this.#fetch(`${this.#base}${path}`, {
        ...init,
        signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
      })
    } catch (error) {
      if (signal?.aborted) throw error
      throw new UltrixDatabaseError(
        timeout.aborted
          ? "The router's database page (port 8080) did not answer"
          : "The router's database page (port 8080) could not be reached",
      )
    }
    if (!response.ok) {
      const text = (await response.text().catch(() => '')).replace(/\p{Cc}/gu, ' ').trim().slice(0, 160)
      throw new UltrixDatabaseError(
        text.length > 0 ? `The router refused: ${text}` : `The router refused (${String(response.status)})`,
      )
    }
    return response
  }
}

export function databaseModeRefusal(mode: UltrixDatabaseMode): string {
  switch (mode) {
    case 'protect':
      return "The router's database is protected; turn Protect off in DashBoard to rename"
    case 'cancel-apply':
    case 'multi-edit':
      return "The router's database is being edited in DashBoard (not Auto Save); renames wait until that is saved"
    default:
      return "The router's database mode could not be read"
  }
}
