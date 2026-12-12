import { z } from 'zod'

const Id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/u)
/** The part of its page a module shows in a window. Only the module reads it. */
export const ModuleFrontendViewSchema = z.string().min(1).max(128)
/** What a module calls that part: one line, shown after Hubble and the module's name. */
export const ModuleFrontendWindowTitleSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .refine((value) => !/[\u0000-\u001f\u007f]/u.test(value), 'A window title is one line')
/** One part of a page the sidebar offers to open in a window of its own. */
export const ModuleWindowPartSchema = z.strictObject({
  view: ModuleFrontendViewSchema,
  title: ModuleFrontendWindowTitleSchema,
})
/** The most parts one page lists in the sidebar. */
export const MODULE_WINDOW_PARTS_LIMIT = 24
/** Parts a page lists: the same views twice would open the same window. */
export const ModuleWindowPartsSchema = z
  .array(ModuleWindowPartSchema)
  .min(1)
  .max(MODULE_WINDOW_PARTS_LIMIT)
  .refine(
    (parts) => new Set(parts.map((part) => part.view)).size === parts.length,
    'Each part needs its own view',
  )
export type ModuleWindowPart = z.infer<typeof ModuleWindowPartSchema>
/** Static browser assets live under ui/; backend files are never served to a page. */
export const ModuleFrontendSectionSchema = z
  .strictObject({
    type: z.literal('custom'),
    id: Id,
    label: z.string().trim().min(1).max(160),
    entry: z
      .string()
      .max(240)
      .regex(/^ui\/(?:[A-Za-z0-9_][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_][A-Za-z0-9_.-]*\.html$/u),
    height: z.int().min(48).max(1600).default(560),
    commands: z
      .array(
        z.strictObject({
          id: Id,
          label: z.string().trim().min(1).max(160),
        }),
      )
      .max(128),
    /**
     * Module settings this page may save with `saveSettings`. Each ID is one of the module's
     * declared settings and never a secret. Requires module-frontend-settings-v1.
     */
    settings: z.array(Id).min(1).max(64).optional(),
    /**
     * `true`: Module Connections keeps showing the settings this page lists under `settings`,
     * so the page is a second way to set them rather than the only one. Without it Module
     * Connections leaves them to the page and names the page instead.
     * Requires module-frontend-connection-settings-v1.
     */
    settingsInConnections: z.literal(true).optional(),
    /**
     * `'keep-open'`: the page stays open while its module restarts, for example after a settings
     * save, and hears of it through `onRestart`. Without it Hubble reloads the page for each
     * restart. Requires module-frontend-restart-v1.
     */
    restart: z.literal('keep-open').optional(),
    /**
     * `true`: the page is built to be open in several windows at once, each copy following what
     * the others save, and it may open parts of itself in windows of their own with
     * `openWindow`. Without it Hubble still shows the page live in every window, and two copies
     * editing the same thing at once can lose a change.
     * Requires module-page-windows-v1.
     */
    windows: z.literal(true).optional(),
    /**
     * Parts of the page the sidebar offers under **Open in its own window ›**, each opened in a
     * window that shows only that part: `page.view` is the part's `view` there. Either the list
     * itself, for parts that never change, or `{ value }`, the name of a published state value
     * that holds the list, for parts the operator adds, such as sheets. Requires `windows: true`.
     */
    parts: z
      .union([ModuleWindowPartsSchema, z.strictObject({ value: z.string().min(1).max(96) })])
      .optional(),
  })
  .refine((value) => value.parts === undefined || value.windows === true, {
    message: 'A page lists parts to open in windows only with windows: true',
    path: ['parts'],
  })
  .refine(
    (value) => new Set(value.commands.map((command) => command.id)).size === value.commands.length,
    'Duplicate custom page command ID',
  )
  .refine(
    (value) => new Set(value.settings ?? []).size === (value.settings ?? []).length,
    'Duplicate custom page setting ID',
  )
  .refine((value) => value.settingsInConnections === undefined || !!value.settings, {
    message: 'A page keeps settings in Module Connections only when it lists settings',
    path: ['settingsInConnections'],
  })

/**
 * What a call fails with while the module behind a page that stays open is between two runs.
 * The page asks again once `onRestart` fires.
 */
export const MODULE_RESTARTING_MESSAGE = 'Module is restarting'
/**
 * What `readSettings` fails with while Hubble has not yet read the connection's saved settings,
 * for example just after HubDash opens or reconnects. It passes: show the settings as loading,
 * keep what the operator typed, and read again shortly or after `onRestart`.
 */
export const MODULE_SETTINGS_NOT_READ_MESSAGE =
  "Hubble has not read this connection's settings yet. Try again in a moment."
export const ModuleFrontendTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/u)
export const ModuleFrontendReadySchema = z.strictObject({
  type: z.literal('hubble.module.frontend.ready.v1'),
  id: z.string().regex(/^[a-f0-9]{32}$/u),
})
/** Sent with the port: where the page is shown. Pages built before windows do not read it. */
export const ModuleFrontendWindowSchema = z.strictObject({
  /** The view this window shows, or null for the module's whole page. */
  view: ModuleFrontendViewSchema.nullable(),
  /** Whether `openWindow` can open a window here. False in a plain browser. */
  canOpen: z.boolean(),
})
export const ModuleFrontendValueSchema = z
  .json()
  .refine(
    (value) => JSON.stringify(value).length <= 262_144,
    'Custom page payload exceeds 256K characters',
  )
/**
 * Feedback defaults (module-feedback-defaults-v1): named looks for the module's Matrix feedback
 * triggers, saved by Hubble with the workspace and used by keys whose trigger cell names one, as
 * in =Studio. A page lists them per action, renames, removes and adds them, picks the one new
 * keys get, and asks Hubble to open its feedback editor on one.
 */
const FeedbackDefaultIdSchema = z.string().regex(/^fd-[a-z0-9]{6,32}$/u)
const FeedbackDefaultNameSchema = z.string().min(1).max(40)
const FeedbackColorSchema = z.string().regex(/^#[0-9A-Fa-f]{6}$/u)
const FeedbackPartSchema = z.enum(['background', 'outline', 'bar'])
const FeedbackMoveSchema = z.strictObject({
  kind: z.enum(['blink', 'fade']),
  cycleMs: z.int().min(200).max(10000),
})
/** One trigger's change from the module's look, as a key or a default saves it. */
export const ModuleFeedbackLookSchema = z.strictObject({
  off: z.literal(true).optional(),
  part: FeedbackPartSchema.optional(),
  color: FeedbackColorSchema.optional(),
  effect: FeedbackMoveSchema.nullable().optional(),
})
export const ModuleFeedbackLooksSchema = z.record(Id, ModuleFeedbackLookSchema)
/** A trigger of one action, in the module's order, highest priority first. */
export const ModuleFeedbackDefaultsTriggerSchema = z.strictObject({
  id: Id,
  label: z.string().max(160),
  part: FeedbackPartSchema,
  color: FeedbackColorSchema,
  effect: FeedbackMoveSchema.optional(),
  group: z.strictObject({ id: Id, label: z.string().max(160) }).optional(),
})
export const ModuleFeedbackDefaultSchema = z.strictObject({
  id: FeedbackDefaultIdSchema,
  name: FeedbackDefaultNameSchema,
  looks: ModuleFeedbackLooksSchema,
  /** Keys whose trigger cell names it now. */
  keys: z.int().min(0),
  /** New keys of the action start with it. */
  newKeys: z.boolean(),
  /** A key drawn with these looks and every trigger on, as a data: URL for an <img>. */
  face: z.string().max(65_536),
})
export const ModuleFeedbackDefaultsActionSchema = z.strictObject({
  /** The action's value in the Matrix's primary field, such as select-camera. */
  actionType: z.string().max(256),
  label: z.string().max(160),
  /** Keys of this action, those with looks of their own, and those on the module's own looks. */
  keys: z.int().min(0),
  ownKeys: z.int().min(0),
  moduleKeys: z.int().min(0),
  /** A key drawn with the module's own looks. */
  moduleFace: z.string().max(65_536),
  triggers: z.array(ModuleFeedbackDefaultsTriggerSchema).max(64),
  defaults: z.array(ModuleFeedbackDefaultSchema).max(256),
})
export const ModuleFeedbackDefaultsSchema = z.strictObject({
  /** What Hubble calls the module, for "Cyanview’s own". */
  moduleLabel: z.string().max(160),
  /** Each action of the module's Matrix that has triggers, in the Matrix's order. */
  actions: z.array(ModuleFeedbackDefaultsActionSchema).max(128),
})
export type ModuleFeedbackDefaults = z.infer<typeof ModuleFeedbackDefaultsSchema>
/** A change a page asks for. Several in one request are one step to undo. */
export const ModuleFeedbackDefaultChangeSchema = z.discriminatedUnion('kind', [
  /** A new default of an action, starting from the looks given, or the module's own. */
  z.strictObject({
    kind: z.literal('add'),
    actionType: z.string().max(256),
    name: FeedbackDefaultNameSchema,
    looks: ModuleFeedbackLooksSchema.optional(),
  }),
  z.strictObject({
    kind: z.literal('rename'),
    id: FeedbackDefaultIdSchema,
    name: FeedbackDefaultNameSchema,
  }),
  /** Keys that use it keep its looks as their own. */
  z.strictObject({ kind: z.literal('remove'), id: FeedbackDefaultIdSchema }),
  /** null gives new keys of the action the module's own looks. */
  z.strictObject({
    kind: z.literal('new-keys'),
    actionType: z.string().max(256),
    id: FeedbackDefaultIdSchema.nullable(),
  }),
])
export type ModuleFeedbackDefaultChange = z.infer<typeof ModuleFeedbackDefaultChangeSchema>
/** Where the page's control is, in the page's own CSS pixels, so Hubble's editor opens beside it. */
const FrontendAnchorSchema = z.strictObject({
  left: z.number(),
  top: z.number(),
  width: z.number().min(0),
  height: z.number().min(0),
})

export const ModuleFrontendRequestSchema = z.discriminatedUnion('operation', [
  z.strictObject({
    id: Id,
    operation: z.literal('call'),
    commandId: Id,
    value: ModuleFrontendValueSchema,
  }),
  z.strictObject({ id: Id, operation: z.literal('state') }),
  /** Save some of the module's own settings. Hubble accepts only the IDs the section declares. */
  z.strictObject({
    id: Id,
    operation: z.literal('settings'),
    values: z
      .record(Id, z.json())
      .refine((values) => Object.keys(values).length >= 1, 'Name at least one setting')
      .refine(
        (values) => JSON.stringify(values).length <= 262_144,
        'Custom page payload exceeds 256K characters',
      ),
  }),
  /**
   * Read the saved values of the settings the section lists, as Module Connections shows them.
   * Requires module-frontend-connection-settings-v1.
   */
  z.strictObject({ id: Id, operation: z.literal('settings-read') }),
  /**
   * Show Module Connections, for a setting the page cannot set itself, such as a password. Only
   * in answer to a click or key press. Requires module-frontend-connection-settings-v1.
   */
  z.strictObject({ id: Id, operation: z.literal('open-connections') }),
  /** Open this page in a window of its own, showing `view`. Requires `windows: true`. */
  z.strictObject({
    id: Id,
    operation: z.literal('open-window'),
    view: ModuleFrontendViewSchema,
    title: ModuleFrontendWindowTitleSchema,
  }),
  /** Rename the window this copy of the page was opened in with `open-window`. */
  z.strictObject({
    id: Id,
    operation: z.literal('window-title'),
    title: ModuleFrontendWindowTitleSchema,
  }),
  /** Read the module's feedback defaults. Requires module-feedback-defaults-v1. */
  z.strictObject({ id: Id, operation: z.literal('feedback-defaults') }),
  /** Change them; resolves with the IDs of any added. Requires module-feedback-defaults-v1. */
  z.strictObject({
    id: Id,
    operation: z.literal('feedback-defaults-change'),
    changes: z.array(ModuleFeedbackDefaultChangeSchema).min(1).max(64),
  }),
  /**
   * Open Hubble's feedback editor on one default's looks, beside `anchor`. Only in answer to a
   * click or key press. Requires module-feedback-defaults-v1.
   */
  z.strictObject({
    id: Id,
    operation: z.literal('feedback-defaults-edit'),
    defaultId: FeedbackDefaultIdSchema,
    anchor: FrontendAnchorSchema,
  }),
])
export const ModuleFrontendReplySchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('result'), id: Id, value: ModuleFrontendValueSchema }),
  z.strictObject({ type: z.literal('error'), id: Id, message: z.string().max(1000) }),
  z.strictObject({ type: z.literal('state'), value: ModuleFrontendValueSchema }),
  z.strictObject({ type: z.literal('closed'), message: z.string().max(1000) }),
  /** The module restarted under a page that stays open, and is answering again. */
  z.strictObject({ type: z.literal('restarted') }),
  /**
   * Hubble stopped (`true`) or started again (`false`) taking changes: a confirmation, an
   * import, a lost connection. Requires module-frontend-locked-v1.
   */
  z.strictObject({ type: z.literal('locked'), locked: z.boolean() }),
  /** The feedback defaults changed, here or anywhere else. Requires module-feedback-defaults-v1. */
  z.strictObject({ type: z.literal('feedback-defaults'), value: ModuleFeedbackDefaultsSchema }),
])
export type ModuleFrontendSection = z.infer<typeof ModuleFrontendSectionSchema>
export type ModuleFrontendValue = z.infer<typeof ModuleFrontendValueSchema>

/** Structural port type keeps the public SDK usable in both browser and Node builds. */
export interface ModuleFrontendPort {
  postMessage(value: unknown): void
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void
  removeEventListener(type: 'message', listener: (event: { data: unknown }) => void): void
  start(): void
  close(): void
}

export interface ModuleFrontendWindow {
  readonly parent: { postMessage(message: unknown, targetOrigin: string): void }
  addEventListener(
    type: 'message',
    listener: (event: {
      data: unknown
      source: unknown
      ports: readonly ModuleFrontendPort[]
    }) => void,
  ): void
  removeEventListener(
    type: 'message',
    listener: (event: {
      data: unknown
      source: unknown
      ports: readonly ModuleFrontendPort[]
    }) => void,
  ): void
}

/** Call in the package's browser entry. Only the containing host may supply the port. */
export function connectModuleFrontend(
  target: ModuleFrontendWindow,
  signal?: AbortSignal,
): Promise<ReturnType<typeof createModuleFrontendClient>> {
  return new Promise((resolve, reject) => {
    // getRandomValues also works on remote HTTP dashboards, where randomUUID is unavailable.
    const handshakeId = [...crypto.getRandomValues(new Uint8Array(16))]
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('')
    const finish = () => {
      clearInterval(retry)
      clearTimeout(timeout)
      target.removeEventListener('message', receive)
      signal?.removeEventListener('abort', abort)
    }
    const abort = () => {
      finish()
      reject(new Error('Module page connection cancelled'))
    }
    const receive = (event: {
      data: unknown
      source: unknown
      ports: readonly ModuleFrontendPort[]
    }) => {
      const data = event.data as {
        type?: unknown
        id?: unknown
        window?: unknown
        features?: unknown
      } | null
      if (
        event.source !== target.parent ||
        data?.type !== 'hubble.module.frontend.connect.v1' ||
        data.id !== handshakeId ||
        event.ports.length !== 1
      )
        return
      const port = event.ports[0]
      if (!port) return
      finish()
      // A Hubble from before windows sends none: the page is whole and cannot open any.
      const shown = ModuleFrontendWindowSchema.safeParse(data.window)
      // A Hubble from before module-feedback-defaults-v1 sends no features.
      const features = z.array(Id).max(256).safeParse(data.features)
      resolve(
        createModuleFrontendClient(
          port,
          shown.success ? shown.data : undefined,
          features.success ? features.data : [],
        ),
      )
    }
    const ready = () => {
      target.parent.postMessage({ type: 'hubble.module.frontend.ready.v1', id: handshakeId }, '*')
    }
    const retry = setInterval(ready, 250)
    const timeout = setTimeout(() => {
      finish()
      reject(new Error('Hubble page bridge unavailable'))
    }, 15_000)
    target.addEventListener('message', receive)
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    else ready()
  })
}

export function createModuleFrontendClient(
  port: ModuleFrontendPort,
  shown: { readonly view: string | null; readonly canOpen: boolean } = {
    view: null,
    canOpen: false,
  },
  hostFeatures: readonly string[] = [],
) {
  let sequence = 0
  let closed = false
  const pending = new Map<
    string,
    {
      resolve(value: ModuleFrontendValue): void
      reject(error: Error): void
      timer: ReturnType<typeof setTimeout>
    }
  >()
  const listeners = new Set<(state: ModuleFrontendValue) => void>()
  const restartListeners = new Set<() => void>()
  const lockListeners = new Set<(locked: boolean) => void>()
  let locked = false
  const feedbackDefaultsListeners = new Set<(value: ModuleFeedbackDefaults) => void>()
  let latest: ModuleFrontendValue | undefined
  const dispose = (message = 'Module page closed') => {
    if (closed) return
    closed = true
    port.removeEventListener('message', receive)
    for (const item of pending.values()) {
      clearTimeout(item.timer)
      item.reject(new Error(message))
    }
    pending.clear()
    listeners.clear()
    restartListeners.clear()
    lockListeners.clear()
    feedbackDefaultsListeners.clear()
    port.close()
  }
  const receive = (event: { data: unknown }) => {
    const parsed = ModuleFrontendReplySchema.safeParse(event.data)
    if (!parsed.success || closed) return
    const reply = parsed.data
    if (reply.type === 'closed') {
      dispose(reply.message)
      return
    }
    if (reply.type === 'state') {
      latest = reply.value
      for (const listener of listeners) listener(reply.value)
      return
    }
    if (reply.type === 'restarted') {
      for (const listener of [...restartListeners]) listener()
      return
    }
    if (reply.type === 'locked') {
      if (locked === reply.locked) return
      locked = reply.locked
      for (const listener of [...lockListeners]) listener(locked)
      return
    }
    if (reply.type === 'feedback-defaults') {
      for (const listener of [...feedbackDefaultsListeners]) listener(reply.value)
      return
    }
    const item = pending.get(reply.id)
    if (!item) return
    pending.delete(reply.id)
    clearTimeout(item.timer)
    if (reply.type === 'error') item.reject(new Error(reply.message))
    else item.resolve(reply.value)
  }
  port.addEventListener('message', receive)
  port.start()
  const request = (
    input:
      | { operation: 'state' }
      | { operation: 'call'; commandId: string; value: ModuleFrontendValue }
      | { operation: 'settings'; values: Record<string, ModuleFrontendValue> }
      | { operation: 'settings-read' }
      | { operation: 'open-connections' }
      | { operation: 'open-window'; view: string; title: string }
      | { operation: 'window-title'; title: string }
      | { operation: 'feedback-defaults' }
      | { operation: 'feedback-defaults-change'; changes: readonly ModuleFeedbackDefaultChange[] }
      | {
          operation: 'feedback-defaults-edit'
          defaultId: string
          anchor: { left: number; top: number; width: number; height: number }
        },
  ) => {
    if (closed) return Promise.reject(new Error('Module page closed'))
    if (pending.size >= 32) return Promise.reject(new Error('Too many pending page requests'))
    const id = `request-${String(++sequence)}`
    const value = ModuleFrontendRequestSchema.parse({ id, ...input })
    return new Promise<ModuleFrontendValue>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error('Module page request timed out'))
      }, 120_000)
      pending.set(id, { resolve, reject, timer })
      try {
        port.postMessage(value)
      } catch (error) {
        pending.delete(id)
        clearTimeout(timer)
        reject(
          error instanceof Error
            ? error
            : new Error('Module page request failed', { cause: error }),
        )
      }
    })
  }
  return {
    call: (commandId: string, value: ModuleFrontendValue = null) =>
      request({ operation: 'call', commandId, value }),
    state: () => request({ operation: 'state' }),
    /**
     * Saves the named module settings, leaving the others as they are, and resolves once
     * Hubble has saved them. Only settings the section lists under `settings` are accepted.
     * A saved setting restarts the module. Show the new values at once and do not wait on this
     * promise to draw them. Hubble then reloads the page, unless the section has
     * `restart: 'keep-open'`: that page stays as it is and hears of the restart through
     * `onRestart`. Requires module-frontend-settings-v1.
     */
    saveSettings: (values: Record<string, ModuleFrontendValue>) =>
      request({ operation: 'settings', values }),
    /**
     * The saved values of the settings the section lists under `settings`, as Module
     * Connections shows them: what was last saved, there or with `saveSettings`, even while the
     * module is still restarting to take it. A setting that has never been saved and has no
     * default is left out. Read again after `onRestart`, or after the page reloads. Fails with
     * `MODULE_SETTINGS_NOT_READ_MESSAGE` while Hubble has not read the connection's settings
     * yet, which passes: show them as loading and read again shortly.
     * Requires module-frontend-connection-settings-v1.
     */
    readSettings: () =>
      request({ operation: 'settings-read' }).then((value) => z.record(Id, z.json()).parse(value)),
    /**
     * Shows Module Connections, for a setting the page cannot set itself, such as a password,
     * which never reaches a page. Call it in answer to a click or key press; Hubble refuses it
     * otherwise, and where Module Connections cannot be shown, such as a window of its own.
     * Requires module-frontend-connection-settings-v1.
     */
    openConnections: () => request({ operation: 'open-connections' }).then(() => undefined),
    /**
     * For a section with `restart: 'keep-open'`: called each time the module has restarted and
     * is answering again. Read everything from the backend again, because what the page holds
     * came from the run that stopped, and calls that run had not answered have failed.
     * Requires module-frontend-restart-v1.
     */
    onRestart(listener: () => void) {
      if (closed) throw new Error('Module page closed')
      restartListeners.add(listener)
      return () => {
        restartListeners.delete(listener)
      }
    },
    /**
     * Called with `true` when Hubble stops taking changes (a confirmation, an import, a lost
     * connection) and with `false` when it takes them again; called at once when it is locked
     * already. While locked the page stays open and every call, settings save and
     * feedback-defaults change is refused with "Hubble is not taking changes right now. Try
     * again in a moment."; reading state still works. Draw the page read-only meanwhile, and
     * do not show a change that was not sent. Requires module-frontend-locked-v1: an older
     * Hubble never calls it.
     */
    onLock(listener: (locked: boolean) => void) {
      if (closed) throw new Error('Module page closed')
      lockListeners.add(listener)
      if (locked) listener(true)
      return () => {
        lockListeners.delete(listener)
      }
    },
    /**
     * The part of the page this window shows: the `view` another copy of the page passed to
     * `openWindow`. Null in the module's whole page. Draw only that part when it is set.
     * Requires module-page-windows-v1.
     */
    view: shown.view,
    /**
     * Whether `openWindow` can open a window here. False in a plain browser, where there are
     * none to open: leave the control that opens one out. Requires module-page-windows-v1.
     */
    canOpenWindows: shown.canOpen,
    /**
     * Opens this page again in a HubDash window of its own, showing the part you name. `view`
     * is yours to choose and arrives as `view` in that window. `title` names the window, after
     * Hubble and the module's name: "Hubble - Cyanview - Camera 3". A view that already has a
     * window comes to the front. Call it in answer to the operator's click or key press; Hubble
     * refuses a window the page asks for by itself. HubDash remembers the window and opens it
     * again with the same `view` next time, so a view must stay meaningful across restarts. For
     * a section with `windows: true`. Requires module-page-windows-v1.
     */
    openWindow: (view: string, title: string) =>
      request({ operation: 'open-window', view, title }).then(() => undefined),
    /**
     * In a window opened with `openWindow`: changes its title, for example after the camera it
     * shows was renamed. Requires module-page-windows-v1.
     */
    setWindowTitle: (title: string) =>
      request({ operation: 'window-title', title }).then(() => undefined),
    /** The host features Hubble offers this page, such as module-feedback-defaults-v1. */
    hostFeatures,
    /**
     * The module's feedback defaults, per action of its Matrix, with how many keys use each.
     * Requires module-feedback-defaults-v1: check `hostFeatures` first, and leave the part of the
     * page that shows them out on a Hubble without it.
     */
    feedbackDefaults: () =>
      request({ operation: 'feedback-defaults' }).then((value) =>
        ModuleFeedbackDefaultsSchema.parse(value),
      ),
    /** Called with the feedback defaults each time they change. Requires module-feedback-defaults-v1. */
    onFeedbackDefaults(listener: (value: ModuleFeedbackDefaults) => void) {
      if (closed) throw new Error('Module page closed')
      feedbackDefaultsListeners.add(listener)
      return () => {
        feedbackDefaultsListeners.delete(listener)
      }
    },
    /**
     * Adds, renames or removes feedback defaults, or picks the one new keys get. The changes are
     * one step to undo in Hubble. Resolves with the IDs of the defaults added, in order. Hubble
     * refuses a name an action already has or that reads as a cell, such as R1. Requires
     * module-feedback-defaults-v1.
     */
    changeFeedbackDefaults: (changes: readonly ModuleFeedbackDefaultChange[]) =>
      request({ operation: 'feedback-defaults-change', changes }).then((value) =>
        z.strictObject({ added: z.array(FeedbackDefaultIdSchema) }).parse(value),
      ),
    /**
     * Opens Hubble's feedback editor on a default's looks, beside `anchor` (your page's CSS pixels,
     * such as an element's getBoundingClientRect()). Resolves with whether the operator applied a
     * change. Call it in answer to a click or key press. Requires module-feedback-defaults-v1.
     */
    editFeedbackDefault: (
      defaultId: string,
      anchor: { left: number; top: number; width: number; height: number },
    ) =>
      request({
        operation: 'feedback-defaults-edit',
        defaultId,
        anchor: {
          left: anchor.left,
          top: anchor.top,
          width: anchor.width,
          height: anchor.height,
        },
      }).then((value) => z.strictObject({ applied: z.boolean() }).parse(value)),
    subscribe(listener: (state: ModuleFrontendValue) => void) {
      if (closed) throw new Error('Module page closed')
      listeners.add(listener)
      if (latest !== undefined) listener(latest)
      return () => {
        listeners.delete(listener)
      }
    },
    dispose,
  }
}
