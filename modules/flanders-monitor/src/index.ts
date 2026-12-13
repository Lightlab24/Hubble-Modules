import type { HubbleModule, ModuleJsonValue } from "@hubble/module-sdk";
import { createBackend } from "./backend.js";
import { migrateMonitorDocument } from "./model.js";

export default {
  // Version 1 kept the text size as a scale on the sheet (model.ts, migrateView).
  migrateDocument: (input) => migrateMonitorDocument(input) as unknown as ModuleJsonValue,
  createInstance: (context) => createBackend(context),
} satisfies HubbleModule;
