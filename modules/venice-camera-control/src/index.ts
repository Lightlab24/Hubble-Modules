import type { HubbleModule, ModuleDocumentMigrationInput, ModuleJsonValue } from "@hubble/module-sdk";
import { createBackend } from './backend.js';
import { DOCUMENT_VERSION, migrateCameraPlan } from './model.js';
import { migratePresetDocument } from './presets-model.js';
/**
 * The pure document migration Hubble runs when this package is chosen over an older one. Version 1 of both documents kept
 * the sheet's text size as a scale on the sheet (model.ts, migrateView).
 */
export function migrateDocument(input:ModuleDocumentMigrationInput):ModuleJsonValue{
  if(input.fromVersion!==1||input.toVersion!==DOCUMENT_VERSION)throw Error('Camera Control can’t move '+input.id+' from version '+input.fromVersion+' to '+input.toVersion+'.');
  if(input.id==='camera-plan')return migrateCameraPlan(input.value) as unknown as ModuleJsonValue;
  if(input.id==='camera-presets')return migratePresetDocument(input.value) as unknown as ModuleJsonValue;
  throw Error('Camera Control has no document called '+input.id+'.');
}
export default { migrateDocument, createInstance: context => createBackend(context,undefined,{watchMs:3000}) } satisfies HubbleModule;
