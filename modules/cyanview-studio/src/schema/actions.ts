import { z } from 'zod'
import { ButtonInteractionSchema } from './button-interactions.js'
import { ActionColumnIdSchema, ConnectionIdSchema, SafeIdentifierSchema } from './primitives.js'

const utf8ByteLength = (value: string): number => new TextEncoder().encode(value).byteLength

export const CyanViewStudioCameraIdSchema = z
  .string()
  .trim()
  .refine(
    (value) => utf8ByteLength(value) >= 1 && utf8ByteLength(value) <= 64,
    'CyanView Studio Camera ID must contain 1..64 UTF-8 bytes after trimming',
  )

export const CyanViewStudioFeedNumberSchema = z.int().min(1)

export const CyanViewStudioFeedIdSchema = z.int()

export const CyanViewStudioSelectFeedActionDefinitionSchema = z
  .strictObject({
    actionId: SafeIdentifierSchema,
    actionColumnId: ActionColumnIdSchema,
    interaction: ButtonInteractionSchema,
    wrap: z.boolean().optional(),
    type: z.literal('cyanview-studio.select-feed'),
    connectionId: ConnectionIdSchema,
    enabled: z.literal(true),
    cameraId: CyanViewStudioCameraIdSchema,
  })
  .readonly()

export const CyanViewStudioSelectFeedNumberActionDefinitionSchema = z
  .strictObject({
    actionId: SafeIdentifierSchema,
    actionColumnId: ActionColumnIdSchema,
    interaction: ButtonInteractionSchema,
    wrap: z.boolean().optional(),
    type: z.literal('cyanview-studio.select-feed-number'),
    connectionId: ConnectionIdSchema,
    enabled: z.literal(true),
    feedNumber: CyanViewStudioFeedNumberSchema,
  })
  .readonly()

export const CyanViewStudioSelectFeedIdActionDefinitionSchema = z
  .strictObject({
    actionId: SafeIdentifierSchema,
    actionColumnId: ActionColumnIdSchema,
    interaction: ButtonInteractionSchema,
    wrap: z.boolean().optional(),
    type: z.literal('cyanview-studio.select-feed-id'),
    connectionId: ConnectionIdSchema,
    enabled: z.literal(true),
    feedId: CyanViewStudioFeedIdSchema,
  })
  .readonly()

/**
 * A feed, node, Power Grade or FX preset as Studio takes it: a number, `id:` and an id,
 * `camera:` and a camera ID for a feed, or a name. Studio decides which one a text names.
 */
export const CyanViewStudioReferenceSchema = z
  .union([z.string(), z.int().min(1)])
  .transform((value) => String(value).trim())
  .refine(
    (value) =>
      Array.from(value).length >= 1 &&
      Array.from(value).length <= 255 &&
      !/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/u.test(value),
    'CyanView Studio names and numbers must be one line of 1..255 characters',
  )

/** A feed, or null for the feed open in Studio when the command is sent. An empty cell is null. */
export const CyanViewStudioFeedSchema = z.preprocess(
  (value) =>
    value === undefined || value === null || (typeof value === 'string' && value.trim() === '')
      ? null
      : value,
  CyanViewStudioReferenceSchema.nullable(),
)

export const CyanViewStudioSwitchSchema = z.enum(['on', 'off', 'toggle'])

const commandAction = <Type extends string, Shape extends z.ZodRawShape>(
  type: Type,
  shape: Shape,
) =>
  z
    .strictObject({
      actionId: SafeIdentifierSchema,
      actionColumnId: ActionColumnIdSchema,
      interaction: ButtonInteractionSchema,
      wrap: z.boolean().optional(),
      type: z.literal(type),
      connectionId: ConnectionIdSchema,
      enabled: z.literal(true),
      ...shape,
    })
    .readonly()

export const CyanViewStudioSetLutFadeActionDefinitionSchema = commandAction(
  'cyanview-studio.set-lut-fade',
  {
    state: z.enum(['on', 'off', 'toggle', 'keep']),
    durationMs: z.int().min(0).max(60_000).nullable(),
    steps: z.int().min(0).max(199).nullable(),
  },
)

export const CyanViewStudioApplyPowerGradeActionDefinitionSchema = commandAction(
  'cyanview-studio.apply-power-grade',
  { feed: CyanViewStudioFeedSchema, powerGrade: CyanViewStudioReferenceSchema },
)

export const CyanViewStudioSetNodeStateActionDefinitionSchema = commandAction(
  'cyanview-studio.set-node-state',
  {
    feed: CyanViewStudioFeedSchema,
    node: CyanViewStudioReferenceSchema,
    state: CyanViewStudioSwitchSchema,
  },
)

export const CyanViewStudioSelectNodeActionDefinitionSchema = commandAction(
  'cyanview-studio.select-node',
  { feed: CyanViewStudioFeedSchema, node: CyanViewStudioReferenceSchema },
)

export const CyanViewStudioApplyFxPresetActionDefinitionSchema = commandAction(
  'cyanview-studio.apply-fx-preset',
  { feed: CyanViewStudioFeedSchema, preset: CyanViewStudioReferenceSchema },
)

export const CyanViewStudioSetPanelLockActionDefinitionSchema = commandAction(
  'cyanview-studio.set-panel-lock',
  { state: CyanViewStudioSwitchSchema },
)

export const CyanViewStudioCommandActionDefinitionSchema = z.union([
  CyanViewStudioSetLutFadeActionDefinitionSchema,
  CyanViewStudioApplyPowerGradeActionDefinitionSchema,
  CyanViewStudioSetNodeStateActionDefinitionSchema,
  CyanViewStudioSelectNodeActionDefinitionSchema,
  CyanViewStudioApplyFxPresetActionDefinitionSchema,
  CyanViewStudioSetPanelLockActionDefinitionSchema,
])

/** The Studio commands beyond feed selection: fade, Power Grade, nodes, FX preset, panel lock. */
export type CyanViewStudioCommandActionDefinition = z.infer<
  typeof CyanViewStudioCommandActionDefinitionSchema
>

export type CyanViewStudioSelectFeedActionDefinition = z.infer<
  typeof CyanViewStudioSelectFeedActionDefinitionSchema
>

export type CyanViewStudioSelectFeedNumberActionDefinition = z.infer<
  typeof CyanViewStudioSelectFeedNumberActionDefinitionSchema
>

export type CyanViewStudioSelectFeedIdActionDefinition = z.infer<
  typeof CyanViewStudioSelectFeedIdActionDefinitionSchema
>
