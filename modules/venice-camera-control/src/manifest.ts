import { defineModuleManifest } from '@hubble/module-sdk/authoring';
import { ModuleDocumentValueSchema } from '@hubble/module-sdk';
import { defaultDocument, DOCUMENT_VERSION } from './model.js';
import { defaultPresetDocument } from './presets-model.js';
export default defineModuleManifest({
  formatVersion: 1,
  apiVersion: 1,
  instanceScope: 'workspace',
  host: { minimumVersion: '2.4.0-beta.14', requiredFeatures: [
    'module-workspace-instances-v1', 'module-pages-v1', 'module-page-icons-v1', 'module-custom-pages-v1', 'module-custom-pages-full-page-v1',
    'module-spreadsheet-controls-v1', 'module-spreadsheet-column-groups-v1', 'module-spreadsheet-column-editor-v1', 'module-spreadsheet-column-visibility-v1', 'module-spreadsheet-column-paint-v1', 'module-spreadsheet-text-size-v1',
    'module-spreadsheet-layout-v1', 'module-spreadsheet-extended-editing-v1', 'module-spreadsheet-workbook-tools-v1', 'module-documents-v1', 'host-service-registry-v1', 'host-alert-choices-v1',
    // Version 1 of both documents kept the sheet's text size as a scale on the sheet (model.ts, migrateView).
    'module-document-migrations-v1',
    'module-page-windows-v1',
    // The page has no look of its own: every piece on it is Hubble's page kit, drawn from marks (ui/index.html), with
    // Hubble's switches and segmented choices, its lanes and cell states on the sheets, its search field, the Columns
    // menu's sections and Clear all columns, and the Undo toast. There is no copy of any of them for an older Hubble.
    'module-page-kit-v1',
    'module-buttons-v1', 'module-controls-v1', 'module-controls-inline-v1', 'module-page-toast-undo-v1',
    'module-spreadsheet-lanes-v1', 'module-spreadsheet-cell-states-v1', 'module-spreadsheet-search-v1',
    'module-spreadsheet-column-sections-v1', 'module-spreadsheet-column-clear-v1'
  ] },
  configVersion: 1,
  capabilities: ['host.documents', 'service.page.cameras'],
  settings: [], actions: [], feedback: [],
  documents: [
    { id: 'camera-plan', label: 'Camera plan', version: DOCUMENT_VERSION, migrate: true, defaultValue: ModuleDocumentValueSchema.parse(defaultDocument()) },
    { id: 'camera-presets', label: 'Camera presets', version: DOCUMENT_VERSION, migrate: true, defaultValue: ModuleDocumentValueSchema.parse(defaultPresetDocument()) }
  ],
  pages: [{ id: 'cameras', label: 'Camera Control', icon: 'ui/camera.svg', layout: 'full-page', sections: [{
    type: 'custom', id: 'frontend', label: 'VENICE camera controls', entry: 'ui/index.html', height: 560,
    // Live in every HubDash window at once: each copy follows what the others save (test/windows.test.ts). The open tab,
    // column layout and expanded sections are saved with the plan, so windows showing the page share them, as chosen.
    windows: true,
    // Cameras and Presets, each in a window of its own from HubDash's sidebar, with no tabs and nothing saved about which
    // tab or camera sheet is open. The views are the tabs' own names.
    parts: [{ view: 'cameras', title: 'Cameras' }, { view: 'presets', title: 'Presets' }],
    commands: [
      { id: 'snapshot', label: 'Read camera plan' }, { id: 'save', label: 'Save camera plan' },
      { id: 'refresh', label: 'Read camera settings' },
      { id: 'disconnect', label: 'Disconnect camera' }, { id: 'send', label: 'Send camera settings' },
      { id: 'cancel-send', label: 'Stop sending camera settings' },
      { id: 'ping', label: 'Check which cameras answer a ping' },
      { id: 'changes', label: 'Wait for the next camera change' },
      { id: 'presets-snapshot', label: 'Read presets' }, { id: 'presets-save', label: 'Save presets' },
      { id: 'send-preset', label: 'Send a preset to a camera' },
      { id: 'cancel-preset', label: 'Stop sending a preset' }
    ]
  }] }],
});
