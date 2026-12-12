import type { HubbleModule, ModuleJsonValue } from '@hubble/module-sdk';
import { createBackend } from './backend.js';
import { migratePlan } from './model.js';
// Version 1 of the plan kept each tab's text size as a scale on its sheet (model.ts, migrateView).
export default { migrateDocument: input => migratePlan(input) as unknown as ModuleJsonValue, createInstance: context => createBackend(context) } satisfies HubbleModule;
