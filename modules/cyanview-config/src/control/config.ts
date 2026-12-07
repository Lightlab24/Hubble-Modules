/** Module-owned MQTT endpoint; workspace labels never form protocol addresses. */
export interface CyanViewRcpConnectionDefinition {
  connectionId: string;
  name: string;
  host: string;
  /** Tried only while `host` won't connect: the address the controller was added by, when it isn't the base. */
  fallbackHost?: string | undefined;
  port: number;
  requestTimeoutMs: number;
  serial?: string;
}

export const commands = [
  ['select-camera', 'Select camera'],
  // The RCP panel's group, as its Preview menu picks one: it then controls every camera in that group together.
  // Custom keeps the id 0.6.15 saved as Select group, with its group's name now in the Camera cell.
  ['select-group-all', 'Select group All'],
  ['select-group', 'Select group Custom'],
  ['deselect-group', 'Deselect group'],
  ['toggle-group', 'Toggle group'],
  ['record-camera', 'Record camera (Toggle)'],
  ['toggle-camera-enabled', 'Enable / Disable Camera'],
  ['enable-all-cameras', 'Enable / Disable All Cameras'],
  ['single-switch', 'Single switch'],
  ['roll-enabled-cameras', 'Start Recording'],
  ['stop-enabled-cameras', 'Stop Recording'],
  ['roll-toggle-enabled-cameras', 'Toggle Recording'],
  ['nd-up-enabled-cameras', 'ND Up'],
  ['nd-down-enabled-cameras', 'ND Down'],
  ['nd-in-enabled-cameras', 'ND In'],
  ['nd-out-enabled-cameras', 'ND Out (Clear)'],
  ['nd-toggle-enabled-cameras', 'ND In / Out (Toggle)'],
  // The camera's look over its post processor's (VP4), as the panel's Proc/VP4 › Priority page sets it.
  ['cam-priority-on-enabled-cameras', 'Camera Priority On'],
  ['cam-priority-off-enabled-cameras', 'Camera Priority Off (Post)'],
  ['cam-priority-toggle-enabled-cameras', 'Camera Priority On / Off (Toggle)'],
  // Opens a dialog in HubDash to type a colour temperature and tint for the enabled cameras (module-prompt-v1).
  ['wb-dialog-enabled-cameras', 'White Balance'],
  ['iso-up-enabled-cameras', 'ISO Up'],
  ['iso-down-enabled-cameras', 'ISO Down'],
  ['base-gain-up-enabled-cameras', 'Base Gain Up'],
  ['base-gain-down-enabled-cameras', 'Base Gain Down'],
  ['save-white-balance-preset-enabled-cameras', 'Add preset (Sony VENICE)'],
] as const;
export type Command = typeof commands[number][0];
export const commandGroup = (command: Command) => command === 'select-camera' ? 'RCP set active camera'
  : groupCommands.includes(command) ? 'RCP group' : 'Cyanview';
export const cameraCommands: readonly string[] = ['select-camera', 'record-camera', 'toggle-camera-enabled'];
export const localCommands: readonly string[] = ['toggle-camera-enabled', 'enable-all-cameras', 'single-switch'];
/**
 * Select, deselect or toggle the RCP panel's group with `<panel>/rcp/action/set/group`. The panel keeps a name of up to
 * 15 characters, takes an empty one as no group, and reports it at `rcp/status/volatile/group` (not retained). A panel is
 * in one group at most, so Deselect group leaves whichever it is in, and Toggle group deselects when the panel reports
 * that group. Decoded from the panel's firmware (26.11.1rc1, the same key in rc4) and seen on RCP 76-108 when its
 * operator picked group All (Dec 6 2026).
 */
export const groupCommands: readonly string[] = ['select-group-all', 'select-group', 'deselect-group', 'toggle-group'];
/** The group actions whose group's name is typed in the Camera cell, as a camera's number is for a camera key. */
export const namedGroupCommands: readonly string[] = ['select-group', 'toggle-group'];
/** The group actions that light while the panel reports their group. */
export const litGroupCommands: readonly string[] = ['select-group-all', ...namedGroupCommands];
/** Actions that go to an RCP panel, so only RCPs and Gateways are offered for them. */
export const panelCommands: readonly string[] = ['select-camera', ...groupCommands];
export const GROUP_NAME_MAX = 15;
/** Put the ND in, take it out, or one then the other, on every checked camera that has ND in/out. */
export const ndCommands: readonly string[] = ['nd-in-enabled-cameras', 'nd-out-enabled-cameras', 'nd-toggle-enabled-cameras'];
/**
 * Camera priority over the post processor, on every checked camera that reports it. A camera keeps one
 * `proc_priority` number, whose bits the RCP panel's Proc/VP4 › Priority page shows as checkboxes ticked while the bit
 * is off: bit 1 (2) Use post processor, bit 2 (4) Camera has priority over post processor. The panel flips a bit and
 * publishes the number to `camhead/action/set/proc_priority`. Decoded from the panel's firmware, 26.11.1rc4 (on RCP
 * 76-108) and rc1, Dec 7 2026; every camera on RCP 76-108 reported 4, the post processor first.
 */
export const priorityCommands: readonly string[] = ['cam-priority-on-enabled-cameras', 'cam-priority-off-enabled-cameras', 'cam-priority-toggle-enabled-cameras'];
export const PROC_USE_POST = 2, PROC_CAMERA_FIRST = 4;
/** Step the base gain of every checked camera that reports one: Up to High, Down to Low on a two-base camera. */
export const baseGainCommands: readonly string[] = ['base-gain-up-enabled-cameras', 'base-gain-down-enabled-cameras'];
export const feedbackCommands = [...localCommands, 'select-camera', ...litGroupCommands, 'record-camera', 'roll-enabled-cameras', 'stop-enabled-cameras', 'roll-toggle-enabled-cameras', ...ndCommands, ...priorityCommands, ...baseGainCommands];
export const forActions = (...actions: string[]) => [{ field: 'actionType', values: actions }];
/** A tap starts these and only a hold this long stops them, so a stray tap can't cut a take. */
export const holdToStop = { ms: 2000 as const, when: forActions('record-camera') };
const cameraActions = ['select-camera', 'record-camera', 'toggle-camera-enabled'];
const groupRecordingActions = ['roll-enabled-cameras', 'stop-enabled-cameras', 'roll-toggle-enabled-cameras'];
const connection = { id: 'connection', label: 'Connection' };
/** What a connection state means along the path: the RIO, then the camera on it. */
const path = (rio: 'on' | 'off', camera: 'on' | 'off' | 'unknown') =>
  [{ label: 'RIO', state: rio }, { label: 'Camera', state: camera }] as const;
/**
 * Feedback states, highest priority first. Each belongs to the actions where it means something, so a
 * row only lists and lights its own. Operators change their looks row by row in Hubble.
 */
export const feedbackTriggers = [
  // Select group All, Custom and Toggle group: the RCP reports that group as the one it controls.
  { id: 'selected', label: 'Selected', part: 'background', color: '#37A65B', when: forActions('select-camera', ...litGroupCommands) },
  // From the moment a hold sends Stop until the camera reports it has stopped. Above Recording, which stays on until then.
  { id: 'stopping', label: 'Stopping', part: 'background', color: '#37A65B', effect: { kind: 'blink', cycleMs: 400 }, when: forActions('record-camera') },
  { id: 'rolling', label: 'Recording', part: 'background', color: '#E3242B', when: forActions('record-camera') },
  { id: 'enabled', label: 'Enabled', part: 'background', color: '#37A65B', when: forActions('toggle-camera-enabled') },
  // The bar is the camera's connection path, so Recording rings the outline beside it.
  { id: 'recording', label: 'Recording', part: 'outline', color: '#E3242B', effect: { kind: 'fade', cycleMs: 2000 }, when: forActions('select-camera', 'toggle-camera-enabled') },
  // The connection path, one at a time: online, its RIO reached with no camera there, or its RIO not reached.
  // One setting to an operator, so Hubble lists them together and can put their looks on every camera key.
  { id: 'online', label: 'Online', part: 'bar', color: '#2563EB', group: connection, marks: path('on', 'on'), when: forActions(...cameraActions) },
  { id: 'offline', label: 'Camera offline', part: 'bar', color: '#E0C829', group: connection, marks: path('on', 'off'), when: forActions(...cameraActions) },
  { id: 'rio-offline', label: 'RIO offline', part: 'bar', color: '#F97316', group: connection, marks: path('off', 'unknown'), when: forActions(...cameraActions) },
  // No camera under the number on any controller: nothing to reach, so a quiet grey rather than a fault.
  { id: 'not-configured', label: 'Not configured', part: 'bar', color: '#8A8F98', group: connection, marks: [{ label: 'No camera set up', state: 'unknown' }] as const, when: forActions(...cameraActions) },
  { id: 'all-enabled', label: 'All enabled', part: 'background', color: '#37A65B', when: forActions('enable-all-cameras') },
  { id: 'some-enabled', label: 'Some enabled', part: 'background', color: '#F59E0B', when: forActions('enable-all-cameras') },
  { id: 'single-switch', label: 'Single switch on', part: 'background', color: '#37A65B', when: forActions('single-switch') },
  { id: 'all-rolling', label: 'All rolling', part: 'background', color: '#E3242B', when: forActions(...groupRecordingActions) },
  { id: 'some-rolling', label: 'Some rolling', part: 'bar', color: '#F59E0B', when: forActions(...groupRecordingActions) },
  // Counted over the checked cameras that have ND in/out; a camera without one doesn't count either way.
  { id: 'nd-in', label: 'ND in', part: 'background', color: '#37A65B', when: forActions(...ndCommands) },
  { id: 'some-nd-in', label: 'Some ND in', part: 'bar', color: '#F59E0B', when: forActions(...ndCommands) },
  // Counted over the checked cameras that report a priority; one that reports none doesn't count either way.
  { id: 'camera-priority', label: 'Camera priority', part: 'background', color: '#37A65B', when: forActions(...priorityCommands) },
  { id: 'some-camera-priority', label: 'Some camera priority', part: 'bar', color: '#F59E0B', when: forActions(...priorityCommands) },
  // Counted over the checked cameras that report Low or High; one reporting anything else doesn't count.
  { id: 'base-high', label: 'High base', part: 'background', color: '#37A65B', when: forActions('base-gain-up-enabled-cameras') },
  { id: 'base-low', label: 'Low base', part: 'background', color: '#37A65B', when: forActions('base-gain-down-enabled-cameras') },
  { id: 'base-mixed', label: 'Mixed base', part: 'bar', color: '#F59E0B', when: forActions(...baseGainCommands) },
] as const;
