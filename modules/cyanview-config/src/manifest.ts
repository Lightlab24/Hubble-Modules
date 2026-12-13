import { defineModuleManifest } from '@hubble/module-sdk/authoring';
import { documentDefinitions } from './repository.js';
import { ModuleFrontendSectionSchema } from '@hubble/module-sdk/frontend';
import { matrix, controlActions } from './control/matrix.js';
import { windowParts } from './window-parts.js';
import {
  MODULE_SPREADSHEET_CONTROLS_FEATURE,
  MODULE_SPREADSHEET_COLUMN_GROUPS_FEATURE,
  MODULE_SPREADSHEET_EXTENDED_EDITING_FEATURE,
  MODULE_SPREADSHEET_LAYOUT_FEATURE,
} from '@hubble/module-sdk/spreadsheet-controls';
export default defineModuleManifest({
  formatVersion: 1, apiVersion: 1, configVersion: 1,
  instanceScope: 'workspace',
  host: { minimumVersion: '2.4.0-beta.14', requiredFeatures: [
    // Every general piece of the page is Hubble's (the page kit): buttons, fields, strips, dialogs, menus, lists, toasts.
    // One feature covers the whole kit, and there is no copy of any piece for a Hubble without it.
    'module-page-kit-v1',
    // Older than the kit, so every Hubble with the kit has them: the page uses them with no check.
    'module-feedback-defaults-v1', 'module-page-toast-undo-v1',
    // The sheets are drawn by Hubble: cell states, lanes, column sections and undo, with no copy of the page's own.
    'module-spreadsheet-cell-states-v1', 'module-spreadsheet-lanes-v1', 'module-spreadsheet-column-sections-v1', 'module-spreadsheet-history-v1',
    'module-workspace-instances-v1', 'module-pages-v1', 'module-page-icons-v1', 'module-custom-pages-v1', 'module-documents-v1',
    'host-service-registry-v1', 'module-custom-pages-full-page-v1', 'module-helpers-v1',
    MODULE_SPREADSHEET_CONTROLS_FEATURE, MODULE_SPREADSHEET_COLUMN_GROUPS_FEATURE, MODULE_SPREADSHEET_EXTENDED_EDITING_FEATURE,
    MODULE_SPREADSHEET_LAYOUT_FEATURE,
    'module-spreadsheet-column-editor-v1', 'module-spreadsheet-workbook-tools-v1',
    'module-spreadsheet-column-visibility-v1', 'module-spreadsheet-column-paint-v1', 'module-spreadsheet-text-size-v1',
    'module-workspace-actions-v1', 'module-workspace-matrix-choices-v1', 'module-matrix-v1',
    'module-matrix-row-fields-v1', 'module-feedback-observers-v1', 'module-choice-bindings-v1',
    'module-choices-v2', 'module-fields-v2', 'module-runtime-directory-v1', 'module-feedback-triggers-v1', 'module-feedback-trigger-conditions-v1',
    // Record camera starts on a tap and stops on a 2-second hold, so it needs the hold lane.
    'module-matrix-hold-v1',
    // The connection path's three states are one Connection setting in the trigger popup.
    'module-feedback-trigger-groups-v1',
    // ND In/Out and Base Gain have their own key states, which takes Cyanview past 16 triggers.
    'module-feedback-triggers-64-v1',
    // White Balance asks for a temperature and tint in a HubDash dialog that follows the checked cameras.
    'module-prompt-v1',
    'module-prompt-update-v1',
    // The page can be live in several HubDash windows at once, each copy following what the others save (0.1.112).
    'module-page-windows-v1',
    // A group key's Camera cell holds its group's name, copied rather than continued as a series by a fill (0.6.16).
    'module-matrix-fill-rules-v1',
  ] },
  capabilities: ['host.documents', 'host.helpers', 'service.page.studio', 'state-feedback'],
  // The id stays sampleData, which saved workspaces already hold.
  settings: [{ id: 'sampleData', label: 'Simulated', type: 'boolean', required: true, default: false,
    description: 'Runs simulated Cyanview controllers inside Hubble: a RIO and two RCPs with cameras. Nothing goes on the network. Your real Cyanview setup is kept apart and comes back when this is off.' }],
  matrix,
  actions: [{ id: 'camera-control', label: 'Cyanview', description: 'Named Cyanview routing and camera controls.',
    completion: 'response', completionAlternatives: ['local', 'state-confirmed'], timeoutMs: 120000, fields: [] }, ...controlActions],
  feedback: [{ id: 'camera-control', label: 'Cyanview', description: 'Camera selection and observed controller state.', fields: [] }],
  documents: documentDefinitions(),
  helpers: [{
    id: 'icmp-probe', label: 'IP discovery',
    variants: (['darwin', 'linux'] as const).flatMap(platform => (['arm64', 'x64'] as const).map(arch => ({ platform, arch, runtime: 'node' as const, nodeMajor: 22, entry: 'helpers/ping.mjs' }))),
    // open-page starts the browser at a controller's own web page. A page can't: Hubble's frame opens no windows.
    // reveal shows a saved support capture in Finder, for the same reason.
    methods: [{ id: 'batch', readOnly: true, timeoutMs: 10000 }, { id: 'open-page', readOnly: false, timeoutMs: 10000 }, { id: 'reveal', readOnly: false, timeoutMs: 10000 }],
    // Discover keeps one ping batch going per worker (four), so room is left beside them to open a page.
    // At four, a link couldn't be clicked while a search ran: "Helper request capacity reached" (Nov 20, 2026).
    readinessTimeoutMs: 5000, maxConcurrent: 8, memoryMb: 64,
  }],
  pages: [{ id: 'studio', label: 'Cyanview', icon: 'ui/logo.svg', layout: 'full-page', sections: [ModuleFrontendSectionSchema.parse({
    type: 'custom', id: 'frontend', label: 'Cyanview configuration', entry: 'ui/index.html',
    // Built to be open in several windows at once: every copy follows the saved plan's revision, a save on an older
    // plan puts only that copy's own changes onto it, and where each copy is stays its own (ui-plan-follow.js).
    windows: true,
    // Right-click Cyanview in the sidebar, and Open in its own window › offers each tab in a window of its own
    // (ui-part-window.js).
    parts: windowParts.map(part => ({ ...part })),
    commands: ['read-plan', 'read-part', 'save-plan', 'save-begin', 'save-part', 'save-commit', 'send', 'clear-network', 'send-begin', 'send-part', 'send-commit', 'scan', 'stop-scan', 'probe', 'find-rig', 'import-device', 'import-part', 'refresh', 'choice-catalogs', 'options', 'firmware-begin', 'firmware-part', 'firmware-commit', 'firmware-targets', 'firmware-install', 'firmware-status', 'remi-state', 'remi-send', 'remi-route', 'camera-control-state', 'camera-control-mutate', 'camera-enabled', 'camera-refresh', 'open-device-page', 'setup-guide', 'page-view', 'projects', 'panel-settings-send', 'camera-priority-send', 'capture-probe', 'capture-status', 'capture-start', 'capture-stop', 'capture-discard', 'capture-download', 'capture-reveal'].map(id => ({ id, label: id })),
  })] }],
});
