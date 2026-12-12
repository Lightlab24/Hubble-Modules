import { defineModuleManifest } from "@hubble/module-sdk/authoring";
import { ModuleDocumentValueSchema } from "@hubble/module-sdk";
import { actions, feedback, matrix, PAGE_ID } from "./actions.js";
import { defaultDocument, DOCUMENT_ID, DOCUMENT_VERSION } from "./model.js";

export default defineModuleManifest({
  formatVersion: 1,
  apiVersion: 1,
  // One Flanders module per workspace; its page lists every monitor.
  instanceScope: "workspace",
  host: {
    minimumVersion: "2.4.0-beta.14",
    requiredFeatures: [
      "module-workspace-instances-v1",
      "module-pages-v1",
      "module-page-icons-v1",
      "module-custom-pages-v1",
      "module-custom-pages-full-page-v1",
      // Every general piece of the page is Hubble's, from the page kit, with no copy of its own to
      // fall back on: the header, the strips, the buttons, the sheet and its editor, the states.
      "module-page-kit-v1",
      "module-theme-v1",
      "module-buttons-v1",
      "module-controls-v1",
      "module-page-toast-undo-v1",
      "module-spreadsheet-cell-states-v1",
      "module-spreadsheet-controls-v1",
      "module-spreadsheet-layout-v1",
      "module-spreadsheet-extended-editing-v1",
      "module-spreadsheet-text-size-v1",
      "module-spreadsheet-workbook-tools-v1",
      "module-documents-v1",
      // Version 1 of the monitor list kept its text size as a scale on the sheet (model.ts, migrateView).
      "module-document-migrations-v1",
      "host-service-registry-v1",
      "module-fields-v2",
      "module-matrix-v1",
      "module-feedback-observers-v1",
      // The page can be open in several HubDash windows at once.
      "module-page-windows-v1",
    ],
  },
  configVersion: 1,
  capabilities: [`service.page.${PAGE_ID}`, "host.documents"],
  documents: [
    { id: DOCUMENT_ID, label: "Flanders monitors", version: DOCUMENT_VERSION, migrate: true, defaultValue: ModuleDocumentValueSchema.parse(defaultDocument()) },
  ],
  settings: [],
  actions: [...actions],
  feedback,
  matrix,
  pages: [
    {
      id: PAGE_ID,
      label: "Flanders",
      icon: "ui/monitor.svg",
      layout: "full-page",
      sections: [
        {
          type: "custom",
          id: "frontend",
          label: "Flanders monitors",
          entry: "ui/index.html",
          height: 560,
          // Live in every window at once: each copy follows the others, and none is refused for
          // being behind or undoes another's work (merge.ts, test/windows.test.ts). The page is one
          // grid with nothing to split, so it lists no parts: the sidebar keeps its single
          // Open in its own window item, which opens the whole page.
          windows: true,
          commands: [
            { id: "snapshot", label: "Read the monitor list" },
            { id: "save", label: "Save the monitor list" },
            { id: "check", label: "Check for other apps" },
            { id: "changes", label: "Wait for the next status change" },
          ],
        },
      ],
    },
  ],
});
