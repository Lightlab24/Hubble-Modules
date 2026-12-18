import { defineModuleManifest } from '@hubble/module-sdk/authoring'
import { matrix } from './matrix.js'

export default defineModuleManifest({
  formatVersion: 1,
  apiVersion: 1,
  host: {
    minimumVersion: '2.4.0-beta.9',
    requiredFeatures: [
      'host-services-v1',
      'module-fields-v2',
      'module-matrix-v1',
      'module-feedback-observers-v1',
      'module-matrix-context-v1',
      'module-matrix-row-fields-v1',
      'module-matrix-fill-rules-v1',
      'module-choices-v2',
      'module-optional-numbers-v1',
      'module-feedback-triggers-v1',
      'module-feedback-trigger-conditions-v1',
      'module-feedback-trigger-groups-v1',
      'module-feedback-legacy-rows-v1',
    ],
  },
  configVersion: 1,
  matrix,
  capabilities: [
    'persistent-connection',
    'state-feedback',
    'service.selectFeed',
    'service.selectFeedByFeedId',
    'service.selectFeedByNumber',
  ],
  settings: [
    {
      id: 'host',
      label: 'Host or IP address',
      type: 'text',
      default: '127.0.0.1',
      required: true,
      description: 'Hostname, IPv4 address, or bracketed IPv6 address of CyanView Studio.',
    },
    {
      id: 'port',
      label: 'Port',
      type: 'number',
      default: 4173,
      required: true,
      integer: true,
      min: 1,
      max: 65535,
    },
    {
      id: 'requestTimeoutMs',
      label: 'Request timeout (ms)',
      type: 'number',
      default: 1500,
      required: true,
      integer: true,
      min: 100,
      max: 4000,
    },
  ],
  actions: [
    {
      id: 'matrix',
      label: 'CyanView Studio command',
      description: 'Runs the action chosen in this Matrix row with the values of the row.',
      completion: 'response',
      timeoutMs: 30000,
      fields: [],
      legacy: true,
    },
    {
      id: 'cyanview-studio.select-feed',
      label: 'Select camera ID',
      description: 'Preserves the existing saved action contract and protocol completion boundary.',
      completion: 'response',
      timeoutMs: 30000,
      fields: [{ id: 'cameraId', label: 'Camera ID', type: 'text', required: true, default: '' }],
    },
    {
      id: 'cyanview-studio.select-feed-id',
      label: 'Select feed ID',
      description: 'Preserves the existing saved action contract and protocol completion boundary.',
      completion: 'response',
      timeoutMs: 30000,
      fields: [
        {
          id: 'feedId',
          label: 'Feed ID',
          type: 'number',
          required: true,
          integer: true,
          default: 0,
        },
      ],
    },
    {
      id: 'cyanview-studio.select-feed-number',
      label: 'Select feed number',
      description: 'Preserves the existing saved action contract and protocol completion boundary.',
      completion: 'response',
      timeoutMs: 30000,
      fields: [
        {
          id: 'feedNumber',
          label: 'Feed number',
          type: 'number',
          required: true,
          integer: true,
          min: 1,
          default: 1,
        },
      ],
    },
    {
      id: 'cyanview-studio.apply-power-grade',
      label: 'Apply Power Grade',
      description:
        "Applies a saved Power Grade to a feed. It replaces the feed's nodes.",
      completion: 'response',
      timeoutMs: 30000,
      fields: [
        {
          id: 'feed',
          label: 'Feed',
          type: 'text',
          required: false,
          default: '',
          description:
            'The feed number in Studio, id: and a feed id, or camera: and a camera ID. Leave empty for the feed open in Studio.',
        },
        {
          id: 'powerGrade',
          label: 'Power Grade',
          type: 'text',
          required: true,
          default: '',
          description: "The Power Grade's name or id.",
        },
      ],
    },
    {
      id: 'cyanview-studio.apply-fx-preset',
      label: 'Apply FX preset',
      description:
        'Applies a saved FX preset to a feed.',
      completion: 'response',
      timeoutMs: 30000,
      fields: [
        {
          id: 'feed',
          label: 'Feed',
          type: 'text',
          required: false,
          default: '',
          description:
            'The feed number in Studio, id: and a feed id, or camera: and a camera ID. Leave empty for the feed open in Studio.',
        },
        {
          id: 'preset',
          label: 'FX preset',
          type: 'text',
          required: true,
          default: '',
          description: "The preset's name or number.",
        },
      ],
    },
    {
      id: 'cyanview-studio.set-node-state',
      label: 'Turn node on or off',
      description:
        'Turns one node of a feed on or off. Toggle reads the node from Studio and sends the opposite.',
      completion: 'response',
      timeoutMs: 30000,
      fields: [
        {
          id: 'feed',
          label: 'Feed',
          type: 'text',
          required: false,
          default: '',
          description:
            'The feed number in Studio, id: and a feed id, or camera: and a camera ID. Leave empty for the feed open in Studio.',
        },
        {
          id: 'node',
          label: 'Node',
          type: 'text',
          required: true,
          default: '',
          description: "The node's name, its number in the graph, or id: and its id.",
        },
        {
          id: 'state',
          label: 'State',
          type: 'choice',
          required: true,
          default: 'on',
          choices: [
            { id: 'on', label: 'On' },
            { id: 'off', label: 'Off' },
            { id: 'toggle', label: 'Toggle' },
          ],
        },
      ],
    },
    {
      id: 'cyanview-studio.select-node',
      label: 'Select node',
      description:
        'Selects one node of a feed in Studio.',
      completion: 'response',
      timeoutMs: 30000,
      fields: [
        {
          id: 'feed',
          label: 'Feed',
          type: 'text',
          required: false,
          default: '',
          description:
            'The feed number in Studio, id: and a feed id, or camera: and a camera ID. Leave empty for the feed open in Studio.',
        },
        {
          id: 'node',
          label: 'Node',
          type: 'text',
          required: true,
          default: '',
          description: "The node's name, its number in the graph, or id: and its id.",
        },
      ],
    },
    {
      id: 'cyanview-studio.set-lut-fade',
      label: 'Set LUT fade',
      description:
        'Turns the LUT fade on or off and sets its duration and steps. Empty numbers are left as Studio has them.',
      completion: 'response',
      timeoutMs: 30000,
      fields: [
        {
          id: 'state',
          label: 'State',
          type: 'choice',
          required: true,
          default: 'on',
          choices: [
            { id: 'on', label: 'On' },
            { id: 'off', label: 'Off' },
            { id: 'toggle', label: 'Toggle' },
            { id: 'keep', label: "Don't change" },
          ],
        },
        {
          id: 'durationMs',
          label: 'Fade duration (ms)',
          type: 'number',
          required: false,
          integer: true,
          min: 0,
          max: 60000,
          default: null,
          description: 'Leave empty to keep what Studio has.',
        },
        {
          id: 'steps',
          label: 'Fade steps',
          type: 'number',
          required: false,
          integer: true,
          min: 0,
          max: 199,
          default: null,
          description: 'Leave empty to keep what Studio has.',
        },
      ],
    },
    {
      id: 'cyanview-studio.set-panel-lock',
      label: 'Lock or unlock panels',
      description:
        "Locks or unlocks Studio's Tangent and MIDI control panels.",
      completion: 'response',
      timeoutMs: 30000,
      fields: [
        {
          id: 'state',
          label: 'State',
          type: 'choice',
          required: true,
          default: 'on',
          choices: [
            { id: 'on', label: 'Lock' },
            { id: 'off', label: 'Unlock' },
            { id: 'toggle', label: 'Toggle' },
          ],
        },
      ],
    },
  ],
  feedback: [
    {
      id: 'matrix',
      label: 'Studio state',
      description:
        'Lights each key from what Studio holds now: a node on, off or selected, the Power Grade last applied, the LUT fade, the panel lock and the open feed. Studio is read twice a second while keys show it.',
      fields: [],
    },
  ],
})
