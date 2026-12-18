import { z } from 'zod'
import { matrixActionSchema } from '@hubble/module-runtime-helpers/matrix'
import {
  CyanViewStudioApplyFxPresetActionDefinitionSchema,
  CyanViewStudioApplyPowerGradeActionDefinitionSchema,
  CyanViewStudioSelectFeedActionDefinitionSchema,
  CyanViewStudioSelectFeedIdActionDefinitionSchema,
  CyanViewStudioSelectFeedNumberActionDefinitionSchema,
  CyanViewStudioSelectNodeActionDefinitionSchema,
  CyanViewStudioSetLutFadeActionDefinitionSchema,
  CyanViewStudioSetNodeStateActionDefinitionSchema,
  CyanViewStudioSetPanelLockActionDefinitionSchema,
} from './schema/actions.js'

/** This module owns its supported action IDs and validation. */
export const legacyActionSchemas = {
  'cyanview-studio.select-feed': CyanViewStudioSelectFeedActionDefinitionSchema,
  'cyanview-studio.select-feed-id': CyanViewStudioSelectFeedIdActionDefinitionSchema,
  'cyanview-studio.select-feed-number': CyanViewStudioSelectFeedNumberActionDefinitionSchema,
  'cyanview-studio.set-lut-fade': CyanViewStudioSetLutFadeActionDefinitionSchema,
  'cyanview-studio.apply-power-grade': CyanViewStudioApplyPowerGradeActionDefinitionSchema,
  'cyanview-studio.set-node-state': CyanViewStudioSetNodeStateActionDefinitionSchema,
  'cyanview-studio.select-node': CyanViewStudioSelectNodeActionDefinitionSchema,
  'cyanview-studio.apply-fx-preset': CyanViewStudioApplyFxPresetActionDefinitionSchema,
  'cyanview-studio.set-panel-lock': CyanViewStudioSetPanelLockActionDefinitionSchema,
} as const
export const actionSchemas = { ...legacyActionSchemas, matrix: matrixActionSchema }
export const ActionDefinitionSchema = z.union([
  CyanViewStudioSelectFeedActionDefinitionSchema,
  CyanViewStudioSelectFeedIdActionDefinitionSchema,
  CyanViewStudioSelectFeedNumberActionDefinitionSchema,
  CyanViewStudioSetLutFadeActionDefinitionSchema,
  CyanViewStudioApplyPowerGradeActionDefinitionSchema,
  CyanViewStudioSetNodeStateActionDefinitionSchema,
  CyanViewStudioSelectNodeActionDefinitionSchema,
  CyanViewStudioApplyFxPresetActionDefinitionSchema,
  CyanViewStudioSetPanelLockActionDefinitionSchema,
])
export type ActionDefinition = z.infer<typeof ActionDefinitionSchema>
