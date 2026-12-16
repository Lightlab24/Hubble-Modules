import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { MODULE_PROMPT_CHANNEL, hostSupports, moduleMatrixColumnActionId, type ModuleContext, type ModuleExecutionContext, type ModuleFeedbackSubscription, type ModulePromptInput, type ModuleValues } from '@hubble/module-sdk';
import { blankDeviceOf, boxLabel, controlDevice, controllerKeyText, controllerName, emptyPlan, keyController, keyControllers, MASTER_RCP, masterDevice, notHereLabel, object, selectsCamera, validIp, type Plan, type RecordValue } from '../model.js';
import type { ShowRepository } from '../plan/repository.js';
import { commands, commandGroup, cameraCommands, localCommands, feedbackCommands, ndCommands, baseGainCommands, PROC_USE_POST, PROC_CAMERA_FIRST, groupCommands, namedGroupCommands, litGroupCommands, panelCommands, GROUP_NAME_MAX, type Command, type CyanViewRcpConnectionDefinition } from './config.js';
import { ControlSelection, everyControllerMutations, numberedCameras, type SelectionMutation } from './selection.js';
import { RcpSession, type CyanViewCameraTarget, type CyanViewCameraParameterStep } from './rcp-session.js';
import type { PanelTopics, PanelWrite } from '../panel-settings/model.js';
import { RecordingCoordinator } from './recording-coordinator.js';
import { recordingCheckpoint } from './recording-checkpoint.js';
import { actionResult, type RecordingTargetResult } from './recording-result.js';

/** What a key that follows the Master RCP reads: the name alone, since the serial is the master's business. */
/** The heading over the boxes in the Cyanview Controller list: a key set to one stays on that box, whatever name it has. */
const boxGroup = 'Always this box';
const masterLabel = (device?: RecordValue, waiting?: { name: string }) => 'Master RCP · ' + (device ? String(device.name || device.serial) : waiting ? waiting.name + ' (not here yet)' : 'not set');
export type FeedbackWait = { baseMs: number; perCameraMs: number; maxMs: number };
export type ControlOptions = {
  cameraSettleMs?: number; session?: (definition: CyanViewRcpConnectionDefinition, changed: () => void) => RcpSession; feedbackWait?: FeedbackWait;
  /** How long a Select camera press shows its camera before the RCP's own report must confirm it. */
  selectHoldMs?: number;
  /** How long an ND In or ND Out press waits for the camera to report the ND state it asked for. */
  ndConfirmMs?: number;
  /** How long a White Balance answer waits for each camera to report the temperature and tint it asked for. */
  whiteBalanceConfirmMs?: number;
  /** How old the plan in memory may be before a press that uses it also has it read again in the background. */
  planRecheckMs?: number;
  /** How long Select camera waits for the RCP to report its new camera before it puts the panel's group back. */
  groupRestoreWaitMs?: number;
  /** How long after that report it waits for the panel to say it left the group, before sending the group again. */
  groupSettleMs?: number;
};
const SELECT_HOLD_MS = 2000;
const GROUP_RESTORE_WAIT_MS = 1500, GROUP_SETTLE_MS = 150, GROUP_RECHECK_MS = 1000;
// Camera 1 on RCP 1 reported each ND change about 65 ms after the command (Nov 18 2026). This leaves room for a slow path.
const ND_CONFIRM_MS = 5000;
const DEFAULT_PRIORITY_WAIT_MS = 120_000;
/** The Camera Priority chosen for one camera in the plan, or null when none was. */
const wantedPriority = (row: unknown): 'camera' | 'post' | null => { const value = object(row).priority; return value === 'camera' || value === 'post' ? value : null; };
/** Camera Priority for a camera Hubble adds, from the plan's Defaults: post, camera or keep. */
const cameraPriorityDefault = (plan: unknown): 'post' | 'camera' | 'keep' => {
  const value = object(object(object(plan).defaults).camera).priority;
  return value === 'camera' || value === 'keep' ? value : 'post';
};
const WB_CONFIRM_MS = 5000;
const WB_DIALOG = 'wb-dialog-enabled-cameras';
// How long a White Balance dialog waits for Send.
const WB_DIALOG_MS = 120_000;
// What the dialog takes. Cyanview reports tint as -0.99 to 0.99; the dialog shows it as -99 to +99.
const WB_TEMP = { min: 2000, max: 15000 }, WB_TINT = { min: -99, max: 99 };
const signedTint = (tint: number) => { const value = Math.round(tint * 100); return value > 0 ? `+${value}` : String(value); };
const cameraList = (numbers: readonly string[]) => numbers.length === 1 ? `Camera ${numbers[0]}` : `Cameras ${numbers.slice(0, -1).join(', ')} and ${numbers.at(-1)}`;
/** What the page shows for one camera on a controller. `online` is null until the camera has reported. */
export type CameraStatus = { recording: 'recording' | 'stopped' | 'unknown'; available: boolean; message: string; online: boolean | null;
  /** Whether its external lens answers, where it has one. */
  lens?: boolean;
  /** Camera Priority: the camera first, or its post processor, as the camera reports it; null when it reports none. */
  priority?: 'camera' | 'post' | null };
const steps: Partial<Record<Command, CyanViewCameraParameterStep>> = {
  'nd-up-enabled-cameras': { parameter: 'nd_filter', direction: 'next' },
  'nd-down-enabled-cameras': { parameter: 'nd_filter', direction: 'prev' },
  'iso-up-enabled-cameras': { parameter: 'master_gain', direction: 'next' },
  'iso-down-enabled-cameras': { parameter: 'master_gain', direction: 'prev' },
  'base-gain-up-enabled-cameras': { parameter: 'gain_mode', direction: 'next' },
  'base-gain-down-enabled-cameras': { parameter: 'gain_mode', direction: 'prev' },
};
const message = (error: unknown) => error instanceof Error ? error.message : 'Cyanview action failed';
/** A group's name as the panel takes it: trimmed, and no longer than it keeps. A number typed in the cell is its name. */
const groupName = (value: unknown) => {
  const name = typeof value === 'string' ? value.trim() : typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
  if (!name) throw new Error('Enter the group’s name in the Camera cell, such as 1');
  if (name.length > GROUP_NAME_MAX) throw new Error(`A group name is up to ${GROUP_NAME_MAX} characters`);
  return name;
};
/**
 * The group a group key names: All for Select group All, none for Deselect group, and otherwise the Camera cell. A key
 * set up on 0.6.15 kept it in a Group cell, and the Advanced action has a Group field of its own.
 */
const groupOf = (command: string, values: ModuleValues) => {
  if (command === 'select-group-all') return 'All';
  if (!namedGroupCommands.includes(command)) return '';
  return groupName([values['module.cameraNumber'], values.group, values['module.group']].find(value => value !== undefined && value !== null && String(value).trim() !== ''));
};
const number = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 999999;
/** Some cameras take several seconds to report. Too short a wait leaves them refusing until fresh status. */
export const RECORDING_FEEDBACK_TIMEOUT_MS = 15_000;
/** A press on many cameras gives each longer to report its state, so a busy RCP doesn't read as a failed press. */
export const FEEDBACK_WAIT: FeedbackWait = { baseMs: RECORDING_FEEDBACK_TIMEOUT_MS, perCameraMs: 500, maxMs: 60_000 };
export const feedbackTimeout = (cameras: number, wait = FEEDBACK_WAIT) => Math.min(wait.maxMs, wait.baseMs + wait.perCameraMs * Math.max(0, cameras - 1));
const SELECTION_QUEUE = 'selection';
/**
 * A press acts on the plan in memory while the watch on the saved plan says it is the saved one. A watch that went
 * quiet without failing would never say otherwise, so a press on a plan last read longer ago than this also has it
 * read again, behind the press.
 */
const PLAN_RECHECK_MS = 30_000;
const controllerQueue = (id: unknown) => `controller/${String(id)}`;
// MQTT goes to a controller's own base address (10.192…), which no other controller can share. The
// address it was added by is only the way back while the base won't connect.
const mqttHost = (device: RecordValue) => String(device.base || device.address || '');
/**
 * A camera's path as the controller sees it: online, its RIO reached with no camera there, or its RIO not reached.
 * The RCP keeps a connection report for every camera whose RIO is up, "online" or "offline", and a new listener has it
 * before the controller reads as ready. A camera it lists with no report has no RIO reaching it (RCP 1, Nov 18 2026:
 * cameras 1-5 listed, their RIOs off the network, no report). The RIO is the camera's only way in, and a Gateway or
 * controller that drops reaches no RIO either, so those read as RIO offline too.
 */
// Not configured: no controller has a camera under that number, so there is nothing to reach (Nov 18 2026: CC9 and CC11).
type Connection = 'online' | 'camera-offline' | 'rio-offline' | 'not-configured';
const reportedConnection = (observation: { readonly online: boolean | null }): Connection =>
  observation.online === true ? 'online' : observation.online === false ? 'camera-offline' : 'rio-offline';
/** The key trigger for each connection state. */
const connectionTrigger: Record<Connection, string> = { online: 'online', 'camera-offline': 'offline', 'rio-offline': 'rio-offline', 'not-configured': 'not-configured' };
const mqttFallback = (device: RecordValue) => {
  const saved = String(device.address || '');
  return saved && saved !== mqttHost(device) ? saved : undefined;
};

/** Owns all new control paths; the standalone RCP/CCC modules are independent. */
export class CameraControl {
  private plan = emptyPlan();
  readonly selection: ControlSelection;
  private sessions = new Map<string, RcpSession>();
  private subscriptions: readonly ModuleFeedbackSubscription[] = [];
  /** A Cyanview key has been pressed since this worker started. The page's setup tour ticks Press a key from it. */
  private pressed = false;
  private feedbackSignal?: AbortSignal;
  private stopped = false;
  private recording: RecordingCoordinator;
  private checkpoint?: ReturnType<typeof recordingCheckpoint>;
  private savedCheckpoint = '';
  private acceptance = new Map<string, Promise<unknown>>();
  private results = new Map<string, { number: unknown; message: string }>();
  private scheduled?: ReturnType<typeof setImmediate>;
  // The cameras each controller reports over MQTT, so a camera added, deleted or renumbered outside
  // this module is noticed without anyone pressing Refresh all.
  private cameraWatches = new Map<string, { text: string; settled: boolean; timer?: ReturnType<typeof setTimeout> }>();
  private cameraChanges: Record<string, number> = {};
  private feedbackSent = new Map<ModuleFeedbackSubscription, string>();
  /**
   * White Balance dialogs this module has open in HubDash, by controller, until Send or their expiry. A camera checked,
   * cleared or reporting a new value refreshes the dialog in place.
   */
  private openWhiteBalance = new Map<string, { until: number; actionId: string; fields: ModuleValues; prompt: ModulePromptInput; text: string }>();
  /**
   * Select camera presses the controller acknowledged, shown at once until the RCP reports a camera change
   * over MQTT or the hold runs out, whichever comes first. Keyed by controller.
   */
  private pendingSelection = new Map<string, { camera: number; reports: number; until: number }>();
  /**
   * Group presses the controller acknowledged, held the same way until the panel reports its group. A group Select camera
   * is putting back is held through the panel's report that it left it (`keep`), until it reports the group again.
   */
  private pendingGroup = new Map<string, { group: string; reports: number; until: number; keep?: boolean }>();
  /** Counts each controller's group presses and restores, so a newer one stops an older restore. */
  private groupTurns = new Map<string, number>();
  // A restarted worker counts from zero again, so an open page must be able to tell.
  private readonly epoch = randomUUID();
  private stateText = '';
  private stateSequence = 0;
  private publishedSequence = -1;
  /** The saved revision `plan` was read at, or undefined when it came from anywhere else and a press must read first. */
  private planRevision: string | null | undefined;
  /** The newest saved revision the plan's watch has reported, or undefined while no watch is running. */
  private watchedRevision: string | null | undefined;
  /**
   * Told each saved revision of the plan the watch reports, whoever saved it: a page, this module's own sends, or
   * Hubble's Undo. The worker publishes it, so every open copy of the page can tell it is behind and read again.
   */
  onPlanRevision?: (revision: string | null) => void;
  private planReadAt = 0;
  private planRefresh?: Promise<void>;
  private planRefreshAgain = false;
  private lifetime?: AbortSignal;
  constructor(private repository: ShowRepository, private context: ModuleContext, private sample: boolean,
    private changed: () => void, private options: ControlOptions = {}) {
    this.selection = new ControlSelection(context.services!, sample, this.plan, () => this.emit(), error => {
      context.log({ level: 'error', stage: 'control-selection', message: message(error).slice(0, 1000) });
    });
    // Runtime files are initialized in start(), when the host grants the directory.
    this.recording = new RecordingCoordinator({ feedbackTimeoutMs: RECORDING_FEEDBACK_TIMEOUT_MS, changed: () => this.emit() });
  }
  async start(signal: AbortSignal) {
    // Recording that isn't known after a restart is about real cameras, so Simulated keeps none of it in the shared file.
    if (!this.sample && this.context.runtimeDirectory) {
      this.checkpoint = recordingCheckpoint(this.context.runtimeDirectory);
      this.recording = new RecordingCoordinator({ feedbackTimeoutMs: RECORDING_FEEDBACK_TIMEOUT_MS, recovery: this.checkpoint.recovery,
        checkpoint: this.checkpoint.checkpoint, changed: () => { this.saveCheckpoint(); this.emit(); } });
      this.checkpoint.write(this.recording.checkpoint());
      this.savedCheckpoint = JSON.stringify(this.recording.checkpoint());
    }
    const saved = await this.repository.read(signal);
    this.plan = saved.plan; this.planRevision = saved.revision; this.planReadAt = Date.now();
    this.selection.setPlan(this.plan);
    await this.selection.start(signal);
    this.lifetime = signal;
    void this.followPlan(signal);
  }
  /** `revision` is the saved revision this plan was read at. A plan from anywhere else has none, and the next press reads the saved one. */
  setPlan(plan: Plan, revision?: string | null) {
    this.plan = plan; this.planRevision = revision;
    if (revision !== undefined) this.planReadAt = Date.now();
    for (const [id, session] of this.sessions) {
      const device = plan.devices.find(row => row.id === id && controlDevice(row));
      if (!device || mqttHost(device) !== session.definition.host || device.serial !== session.definition.serial) {
        this.sessions.delete(id); session.stop(); this.forgetCameraWatch(id);
      } else { session.definition.name = device.name; session.definition.fallbackHost = mqttFallback(device); }
    }
    const cameras = new Set(plan.cameras.map(row => row.id));
    for (const id of this.results.keys()) if (!cameras.has(id)) this.results.delete(id);
    this.selection.setPlan(plan);
    this.applyDefaultPriority();
    this.applyWantedPriority();
  }
  /** True once a controller's MQTT link has been tried and isn't up. False while it is up, untried or not watched. */
  controllerDown(deviceId: string): boolean {
    return this.sessions.get(deviceId)?.snapshot().reachable === false;
  }
  /** Whether a controller's camera reports itself online over MQTT, or null while nothing has said. */
  cameraOnline(deviceId: string, number: number, key: string): boolean | null {
    const session = this.sessions.get(deviceId);
    if (!session || session.snapshot().phase !== 'ready') return null;
    try { return session.captureCamera(number, key).observation.online; } catch { return null; }
  }
  /**
   * A camera as one controller can reach it, for a key's connection: its own report, RIO offline when the controller is
   * down, doesn't list that number, or lists it with no report, and null while that isn't known (a number listed twice).
   * The controller being up is not enough.
   */
  private cameraReach(session: RcpSession | undefined, number: number): { connection: Connection | null; target: CyanViewCameraTarget | null } {
    if (!session) return { connection: null, target: null };
    if (session.snapshot().phase !== 'ready') return { connection: 'rio-offline', target: null };
    try {
      const target = session.captureCamera(number);
      return { connection: reportedConnection(target.observation), target };
    } catch { return { connection: session.listsCamera(number) === false ? 'not-configured' : null, target: null }; }
  }
  async refreshPlan(signal: AbortSignal) {
    const saved = await this.repository.read(signal);
    if (!this.stopped) this.setPlan(saved.plan, saved.revision);
  }
  /** The plan in memory is the saved one: read at the revision the watch last reported, with no newer save of this module's own. */
  private planIsCurrent() {
    return this.watchedRevision !== undefined && this.planRevision === this.watchedRevision && this.planRevision === this.repository.revision;
  }
  /**
   * The plan a press acts on. Reading the saved plan takes four requests to Hubble, so a press only waits for that
   * when the plan in memory may be behind: a save was reported, this module saved one itself, or nothing is watching.
   */
  private async currentPlan(signal: AbortSignal) {
    if (this.planIsCurrent()) {
      if (Date.now() - this.planReadAt > (this.options.planRecheckMs ?? PLAN_RECHECK_MS)) this.refreshPlanBehind();
      return;
    }
    // A read the watch started serves every press waiting on it. If it failed, the press reads for itself and reports why.
    if (this.planRefresh) await this.planRefresh.catch(() => undefined);
    signal.throwIfAborted();
    if (!this.planIsCurrent()) await this.refreshPlan(signal);
  }
  /** Reads the saved plan without holding anything up, and again if another save is reported meanwhile. */
  private refreshPlanBehind() {
    const signal = this.lifetime;
    if (this.stopped || !signal) return;
    if (this.planRefresh) { this.planRefreshAgain = true; return; }
    const refresh = (async () => {
      do { this.planRefreshAgain = false; await this.refreshPlan(signal); }
      while (this.planRefreshAgain && !this.planIsCurrent() && !this.stopped && !signal.aborted);
    })();
    this.planRefresh = refresh;
    void refresh.catch(error => {
      // The plan in memory stays marked as behind, so the next press reads the saved one itself.
      if (!this.stopped && !signal.aborted) this.context.log({ level: 'info', stage: 'control-plan', message: ('Reading the saved configuration failed: ' + message(error)).slice(0, 1000) });
    }).then(() => { if (this.planRefresh === refresh) this.planRefresh = undefined; });
  }
  /**
   * Follows the saved plan, so a press need not read it. While no watch is running nothing vouches for the plan in
   * memory, and each press reads the saved plan first, as every press did before.
   */
  private async followPlan(signal: AbortSignal) {
    for (let failures = 0; !signal.aborted && !this.stopped;) {
      try {
        // Each new watch starts by reading the document, so it catches up on anything missed. Only a later change shows the watch works.
        let changes = 0;
        for await (const document of this.repository.watch(signal)) {
          if (this.stopped) return;
          if (++changes > 1) failures = 0;
          this.watchedRevision = document.revision;
          this.onPlanRevision?.(document.revision);
          if (!this.planIsCurrent()) this.refreshPlanBehind();
        }
      } catch (error) {
        this.watchedRevision = undefined;
        if (signal.aborted || this.stopped) return;
        failures += 1;
        if (failures === 3) this.context.log({ level: 'error', stage: 'control-plan', message: message(error).slice(0, 1000) });
        await delay(Math.min(250 * failures, 5000), undefined, { signal }).catch(() => undefined);
      }
    }
    this.watchedRevision = undefined;
  }
  /** How often a controller has reported a camera added, deleted or renumbered. */
  cameraChangeCount(id: string) { return this.cameraChanges[id] ?? 0; }
  state() {
    const { enabled, singleSwitch } = this.selection.value();
    // keys and pressed tell the page's setup tour that a key uses Cyanview and that one has been pressed.
    const value = { enabled, singleSwitch, controllers: this.controllerStatuses(), cameras: this.cameraStatuses(), systems: this.systems(), cameraChanges: { ...this.cameraChanges }, keys: this.subscriptions.length, pressed: this.pressed, panelSettings: this.panelSettingsState() };
    const text = JSON.stringify(value);
    if (text !== this.stateText) { this.stateText = text; this.stateSequence += 1; }
    return { ...value, epoch: this.epoch, sequence: this.stateSequence };
  }
  /** Each RCP's panel settings as its panel last published them, for the Panel settings tab. */
  private panelSettingsState() {
    const panels: Record<string, { reachable: boolean | null; panel: string | null; version: string | null; joystickVersion: string | null; osVersion: string | null; activeCamera: string | null; values: Record<string, string> }> = {};
    for (const [id, session] of this.sessions) {
      if (this.plan.devices.find(device => device.id === id)?.kind !== 'RCP') continue;
      const settings = session.panelSettings();
      panels[id] = { reachable: session.snapshot().reachable, panel: settings?.panel ?? null, version: settings?.version ?? null, joystickVersion: settings?.joystickVersion ?? null, osVersion: settings?.osVersion ?? null, activeCamera: settings?.activeCamera ?? null, values: { ...(settings?.values ?? {}) } };
    }
    return panels;
  }
  /** What one RCP's panel published, as the panel settings model reads it, or null while it hasn't. */
  panelTopics(deviceId: string): PanelTopics | null {
    const settings = this.sessions.get(deviceId)?.panelSettings();
    return settings ? { version: settings.version ?? undefined, joystickVersion: settings.joystickVersion ?? undefined, activeCamera: settings.activeCamera ?? undefined, values: { ...settings.values } } : null;
  }
  /** One RCP's panel settings with the connection they were read on, so a later read can be told from one made before a restart. */
  panelReport(deviceId: string): { topics: PanelTopics; connection: number } | null {
    const session = this.sessions.get(deviceId), topics = this.panelTopics(deviceId);
    return session && topics ? { topics, connection: session.connections } : null;
  }
  /** The connection count of one RCP's session, or -1 when it has none. */
  panelConnection(deviceId: string): number { return this.sessions.get(deviceId)?.connections ?? -1; }
  /** Sends panel settings to one RCP, one key at a time, each confirmed by its broker. */
  async setPanelSettings(deviceId: string, writes: readonly PanelWrite[], signal: AbortSignal) {
    const session = this.sessions.get(deviceId);
    if (!session) throw new Error('This RCP isn’t connected');
    for (const write of writes) await session.setPanelSetting(write.key, write.payload, signal);
  }
  /**
   * Camera priority over the post processor, from Camera Configuration's Camera Priority column (asked Dec 7, 2026: "i
   * wanted camera priority to be a switch that set all cameras ... easily, not an action"). Each camera's own controller
   * is sent its `proc_priority`: On puts the camera first with the post processor in use, Off puts the post processor
   * first, and the other bits stay as the camera has them. Each waits for the camera to report the new number.
   */
  async setCameraPriority(items: readonly { cameraId: string; cameraFirst: boolean }[], signal: AbortSignal) {
    const results = await Promise.all(items.map(async ({ cameraId, cameraFirst }) => {
      const fail = (text: string) => ({ cameraId, ok: false, message: text.slice(0, 256) });
      // Not here to be told yet: what was chosen for it is kept, and it is given it when it reports in (applyWantedPriority).
      const later = (text: string) => ({ ...fail(text), later: true });
      const row = this.plan.cameras.find(item => item.id === cameraId);
      if (!row) return fail('That camera isn’t in the project');
      if (!this.appliedRow(row)) return later('Send this camera’s number first');
      const session = this.sessions.get(String(row.device));
      if (!session || session.snapshot().phase !== 'ready') return later('Its controller isn’t connected');
      try {
        const target = session.captureCamera(Number(row.number), String(row.elementKey ?? ''));
        if (target.observation.online !== true) return later('Camera offline');
        const now = target.observation.procPriority;
        if (now === null) return later('This camera hasn’t reported a post processor priority');
        const value = cameraFirst ? now & ~(PROC_CAMERA_FIRST | PROC_USE_POST) : now | PROC_CAMERA_FIRST;
        await session.setProcPriority(target, value, signal);
        if (!await this.priorityReported(session, target, value, signal)) return fail('The camera hasn’t reported the new priority');
        return { cameraId, ok: true, message: cameraFirst ? 'Camera has priority' : 'Post has priority' };
      } catch (error) { return fail(message(error)); }
    }));
    this.emit();
    return results;
  }
  /** Cameras this Hubble created, waiting to report in so Camera Priority from Defaults can go on them, and until when. */
  private defaultPriority = new Map<string, number>();
  cameraCreated(id: string) {
    if (this.defaultPriority.size >= 512) return;
    this.defaultPriority.set(id, Date.now() + DEFAULT_PRIORITY_WAIT_MS);
    this.applyDefaultPriority();
  }
  /**
   * Camera Priority from Defaults on each camera this Hubble created, once the plan has its key and the camera reports
   * its priority. A camera already set that way is sent nothing. One that doesn't report in within two minutes is left.
   */
  private applyDefaultPriority() {
    if (!this.defaultPriority.size || this.stopped) return;
    const wanted = cameraPriorityDefault(this.plan);
    for (const [id, until] of [...this.defaultPriority]) {
      if (wanted === 'keep' || Date.now() > until) { this.defaultPriority.delete(id); continue; }
      const row = this.plan.cameras.find(item => item.id === id);
      // A priority chosen for the camera itself is what it gets (applyWantedPriority), not the default.
      if (row && wantedPriority(row)) { this.defaultPriority.delete(id); continue; }
      if (!row || !this.appliedRow(row)) continue;
      const session = this.sessions.get(String(row.device));
      if (!session || session.snapshot().phase !== 'ready') continue;
      let target: CyanViewCameraTarget;
      try { target = session.captureCamera(Number(row.number), String(row.elementKey ?? '')); } catch { continue; }
      const now = target.observation.procPriority;
      if (target.observation.online !== true || now === null) continue;
      this.defaultPriority.delete(id);
      const value = wanted === 'camera' ? now & ~(PROC_CAMERA_FIRST | PROC_USE_POST) : now | PROC_CAMERA_FIRST;
      if (value === now) continue;
      const where = `camera ${String(row.number)} on ${String(row.device)}`;
      void session.setProcPriority(target, value).then(
        () => this.context.log({ level: 'info', stage: 'camera-priority', message: `Defaults: ${wanted === 'camera' ? 'camera' : 'post processor'} priority for new ${where}` }),
        error => this.context.log({ level: 'error', stage: 'camera-priority', message: `Defaults: Camera Priority for new ${where} not set: ${message(error)}`.slice(0, 500) }));
    }
  }
  /** The priority each camera was last checked against while its controller has been connected and the camera online. */
  private priorityChecked = new Map<string, 'camera' | 'post'>();
  /**
   * The Camera Priority chosen for a camera in the plan (its row's `priority`, asked Dec 14, 2026: "we should be able to
   * set up priority before the cameras are online or not ... and when we connect to the RCP we should check that status
   * and change it if need be"). Each camera is checked once when its controller is connected and it reports its
   * priority: one that differs is sent the chosen priority, with its other bits as the camera has them. It is not
   * checked again until the controller or the camera has been away, so a priority changed on the panel since is left
   * as the operator set it.
   */
  private applyWantedPriority() {
    if (this.stopped) return;
    const rows = new Set<string>();
    for (const row of this.plan.cameras) {
      const wanted = wantedPriority(row);
      rows.add(row.id);
      if (!wanted || !this.appliedRow(row)) { this.priorityChecked.delete(row.id); continue; }
      const session = this.sessions.get(String(row.device));
      if (!session || session.snapshot().phase !== 'ready') { this.priorityChecked.delete(row.id); continue; }
      let target: CyanViewCameraTarget;
      try { target = session.captureCamera(Number(row.number), String(row.elementKey ?? '')); } catch { this.priorityChecked.delete(row.id); continue; }
      const now = target.observation.procPriority;
      if (target.observation.online !== true || now === null) { this.priorityChecked.delete(row.id); continue; }
      // Already checked on this connection: a choice made since is sent by the page that made it (setCameraPriority),
      // which says how it went, so it is only noted here.
      const checked = this.priorityChecked.has(row.id);
      this.priorityChecked.set(row.id, wanted);
      if (checked) continue;
      const value = wanted === 'camera' ? now & ~(PROC_CAMERA_FIRST | PROC_USE_POST) : now | PROC_CAMERA_FIRST;
      if (value === now) continue;
      const where = `camera ${String(row.number)} on ${String(row.device)}`;
      void session.setProcPriority(target, value).then(
        () => this.context.log({ level: 'info', stage: 'camera-priority', message: `${wanted === 'camera' ? 'Camera' : 'Post processor'} priority, as chosen, for ${where}` }),
        error => {
          // Not set: it is tried again the next time the camera reports.
          this.priorityChecked.delete(row.id);
          this.context.log({ level: 'error', stage: 'camera-priority', message: `Camera Priority for ${where} not set: ${message(error)}`.slice(0, 500) });
        });
    }
    for (const id of this.priorityChecked.keys()) if (!rows.has(id)) this.priorityChecked.delete(id);
  }
  private async priorityReported(session: RcpSession, target: CyanViewCameraTarget, value: number, signal: AbortSignal) {
    const deadline = Date.now() + (this.options.ndConfirmMs ?? ND_CONFIRM_MS);
    for (;;) {
      if (session.observeTarget(target).procPriority === value) return true;
      if (Date.now() >= deadline) return false;
      await delay(20, undefined, { signal });
    }
  }
  private controllerStatuses() {
    return Object.fromEntries([...this.sessions].map(([id, session]) => [id, session.snapshot().reachable]));
  }
  /** When each controller started and what it runs, for the ones that say. */
  private systems() { return Object.fromEntries([...this.sessions].flatMap(([id, session]) => { const system = session.system?.(); return system ? [[id, system]] : []; })); }
  private cameraStatuses() {
    const statuses: Record<string, CameraStatus> = {};
    for (const row of this.plan.cameras) {
      const session = this.sessions.get(row.device);
      if (session) statuses[row.id] = this.cameraStatus(row, session);
    }
    return statuses;
  }
  /**
   * Whether a camera comes in through a RIO: the device it is plugged into, its own or the one its REMI copy comes
   * from, is a RIO. A camera on a Gateway or RCP has no RIO to be offline (Nov 18 2026: cameras 6 and 10 on the
   * Gateway). Where a copy's origin isn't known, it may come through one.
   */
  private throughRio(row: RecordValue): boolean {
    const remi = row.remi as { origin?: { serial?: unknown } } | undefined;
    const serial = String(remi ? remi.origin?.serial ?? '' : this.plan.devices.find(device => device.id === row.device)?.serial ?? '').toLowerCase();
    if (!serial) return true;
    const device = this.plan.devices.find(item => String(item.serial).toLowerCase() === serial);
    return device ? device.kind === 'RIO' : serial.startsWith('cy-rio-');
  }
  /** A camera with no RIO can't have its RIO offline, so it reads Camera offline instead. */
  private withoutRio(connection: Connection | null, rows: readonly RecordValue[]): Connection | null {
    return connection === 'rio-offline' && rows.length > 0 && rows.every(row => !this.throughRio(row)) ? 'camera-offline' : connection;
  }
  private cameraStatus(row: RecordValue, session: RcpSession): CameraStatus {
    const unavailable = (text: string, online: boolean | null = null): CameraStatus => ({ recording: 'unknown', available: false, message: text.slice(0, 256), online });
    if (!this.appliedRow(row)) return unavailable('Send this camera’s number before using Cyanview controls');
    const connection = session.snapshot();
    if (connection.phase !== 'ready') return unavailable(connection.lastError ?? 'Connecting to the controller');
    let target: CyanViewCameraTarget;
    try { target = session.captureCamera(Number(row.number), String(row.elementKey ?? '')); } catch (error) { return unavailable(message(error)); }
    const { observation } = target, lens = observation.lensOnline === null || observation.lensOnline === undefined ? {} : { lens: observation.lensOnline };
    const connected = this.withoutRio(reportedConnection(observation), [row]);
    if (connected !== 'online') return { ...unavailable(connected === 'rio-offline' ? 'RIO offline' : 'Camera offline', false), ...lens };
    const trustworthy = this.recording.usableObservation(`${row.device}/${target.address}`, target, observation);
    const known = trustworthy && observation.recording !== null;
    const last = this.results.get(row.id);
    // What stops the next press comes first, because an old result would hide it.
    const text = !trustworthy ? 'Waiting for fresh camera state' : observation.recording === null ? 'Waiting for camera status'
      : observation.recordingLocked ? 'Recording locked' : last && last.number === row.number ? last.message : 'Ready';
    const priority = observation.procPriority === null ? null : (observation.procPriority & PROC_CAMERA_FIRST) === 0 ? 'camera' as const : 'post' as const;
    return { recording: !known ? 'unknown' : observation.recording ? 'recording' : 'stopped', available: true, message: text.slice(0, 256), online: true, ...lens, ...(priority ? { priority } : {}) };
  }
  private note(rows: readonly RecordValue[], text: string) {
    for (const row of rows) this.results.set(row.id, { number: row.number, message: text });
    this.emit();
  }
  private session(device: RecordValue) {
    if (this.stopped) throw new Error('Cyanview module is unavailable');
    // Simulated always brings its own sessions to the simulated controllers, and must never fall back to a real one.
    if (this.sample && !this.options.session) throw new Error('Simulated controllers are unavailable');
    let session = this.sessions.get(device.id);
    if (!session) {
      const definition = { connectionId: device.id, name: device.name, serial: device.serial,
        host: mqttHost(device), fallbackHost: mqttFallback(device), port: 1883, requestTimeoutMs: 3000 };
      const id = device.id;
      const changed = () => { this.recording.notify(); this.watchCameraSet(id); this.schedule(); this.applyDefaultPriority(); this.applyWantedPriority(); };
      session = this.options.session?.(definition, changed) ?? new RcpSession(definition, changed);
      this.sessions.set(device.id, session);
      this.settleCameraWatch(id);
    }
    return session;
  }
  async mutate(input: RecordValue, signal: AbortSignal) {
    if (!Array.isArray(input.mutations)) throw new Error('Invalid Cyanview camera selection');
    await this.acceptSelection(String(input.requestId ?? randomUUID()), () => input.mutations as SelectionMutation[], signal);
    return this.state();
  }
  /** Edits apply in the order they were made. Only the wait for the save is left outside the queue, so edits stay immediate. */
  private async acceptSelection(id: string, mutations: () => SelectionMutation[] | Promise<SelectionMutation[]>, signal: AbortSignal) {
    const { saved } = await this.accept(SELECTION_QUEUE, async () => {
      await this.currentPlan(signal);
      return { saved: this.selection.mutate(id, await mutations(), signal) };
    });
    return saved;
  }
  async discover(provider: string, draft: ModuleValues, search: string, cursor: string | null, limit: number, signal: AbortSignal) {
    signal.throwIfAborted();
    const { plan, revision } = provider === 'control-actions'
      ? { plan: emptyPlan(), revision: 'control-actions-v1' } : await this.repository.read(signal);
    let choices: { id: string; label: string; group?: string; values?: Record<string, string | number> }[] = [];
    // The group list comes from what the cameras report, not the saved plan, so its own contents mark it too.
    let listRevision = revision ?? 'initial';
    if (provider === 'control-actions') {
      choices = commands.map(([id, label]) => ({ id, label, group: commandGroup(id) }));
    } else if (provider === 'control-controllers' || provider === 'control-rcps') {
      // First in the list: the project's Master RCP, whichever controller the Cyanview page names. It is offered before one is
      // named, so keys can be set up ahead of the equipment.
      const master = masterDevice(plan);
      const panelOnly = panelCommands.includes(String(draft.actionType)) || provider === 'control-rcps';
      const controllers = plan.devices.filter(device => controlDevice(device) && (!panelOnly || selectsCamera(device)));
      // Each controller is listed by its label on Devices and nothing else, such as RCP 5, and that label is what is saved,
      // so a key goes to whichever box has it when it is pressed (0.6.14). The cell reads the same (0.8.2).
      choices = [{ id: MASTER_RCP, label: masterLabel(master, blankDeviceOf(plan, plan.master?.id)) }, ...controllers.flatMap(device => {
        const text = controllerKeyText(plan, device);
        return text === device.id ? [] : [{ id: text, label: text }];
      }),
      // Devices that aren't here yet, so keys can be set up ahead of them. A key keeps working when the real one arrives.
      ...(plan.blankDevices ?? []).filter(blank => !panelOnly || selectsCamera(blank)).map(blank => ({ id: controllerKeyText(plan, blank), label: notHereLabel(blank) })),
      // Then every box by its serial, with the name it has now in brackets, for a key that must stay on that box whatever
      // it is called (0.8.2).
      ...controllers.map(device => ({ id: String(device.id), label: boxLabel(device), group: boxGroup }))];
    } else if (provider === 'control-cameras' && !namedGroupCommands.includes(String(draft.actionType))) {
      const id = keyController(plan, draft['module.controllerId'] ?? draft.controllerId);
      const local = localCommands.includes(String(draft.actionType)), everywhere = !id && local;
      const controllers = plan.devices.filter(controlDevice).map(device => device.id);
      // A tick is only a saved value, so a camera that hasn't been sent to its controller can have one too.
      const rows = plan.cameras.filter(camera => (everywhere ? controllers.includes(camera.device) : camera.device === id) && (local ? number(Number(camera.number)) : this.appliedRow(camera)));
      // A row covering every controller has one choice per camera number. A copy that shares its number with the
      // controller's own camera isn't offered, because the number means the controller's own.
      choices = rows.filter(camera => numberedCameras(rows, camera.device, camera.number).includes(camera))
        .filter((camera, index, kept) => !everywhere || kept.findIndex(row => Number(row.number) === Number(camera.number)) === index).map(camera => ({
        id: camera.id, label: `${camera.number} · ${camera.name || 'Camera'}`,
        values: { 'module.cameraNumber': Number(camera.number) },
      })).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
    } else if (provider === 'control-groups' || provider === 'control-cameras') {
      // A group key's Camera cell takes the group's name. The list is the groups the row's controller's cameras report,
      // All first since every camera is in it. Nothing is read from the controller for this: one not connected yet
      // offers All alone, and any other name can be typed.
      const device = plan.devices.find(row => row.id === keyController(plan, draft['module.controllerId'] ?? draft.controllerId) && controlDevice(row));
      const groups = new Map(device ? this.sessions.get(device.id)?.cameraGroups() ?? [] : []);
      const names = ['All', ...[...groups.keys()].filter(name => name !== 'All')];
      const cameras = (count?: number) => count === undefined ? '' : ` · ${count} camera${count === 1 ? '' : 's'}`;
      choices = names.map(name => ({ id: name, label: name + cameras(groups.get(name)), values: { 'module.cameraNumber': name } }));
      // A revision is at most 160 characters, so the plan's and the list's are hashed together.
      listRevision = 'groups-' + createHash('sha256').update(JSON.stringify([revision, choices.map(choice => choice.label)])).digest('hex').slice(0, 32);
    } else throw new Error('Unknown Cyanview choice provider');
    const query = search.trim().toLowerCase();
    choices = choices.filter(choice => [choice.label, choice.group, choice.id].some(value => value?.toLowerCase().includes(query)));
    const offset = cursor === null ? 0 : Number(cursor);
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('Invalid choice cursor');
    return { revision: listRevision, choices: choices.slice(offset, offset + limit), nextCursor: offset + limit < choices.length ? String(offset + limit) : null };
  }
  async execute(id: string, fields: ModuleValues, execution: Pick<ModuleExecutionContext, 'signal' | 'log'> & { readonly gesture?: ModuleExecutionContext['gesture'] }) {
    try {
      execution.signal.throwIfAborted();
      if (this.stopped) throw new Error('Cyanview module is unavailable');
      const values = id === 'camera-control' ? object(fields.values) : fields;
      if (values.enabled === false) throw new Error('This action is disabled');
      const command = (id === 'camera-control' ? values.actionType : id) as Command;
      if (!commands.some(([supported]) => command === supported)) throw new Error('Unknown Cyanview action');
      if (!this.pressed) { this.pressed = true; this.emit(); }
      // A key on Master RCP goes to the controller the project names now. With none named it has nowhere to go and says so.
      // The cell is read again on the plan each press acts on, so text such as "RCP 1" means what it names then.
      const cell = values['module.controllerId'] ?? values.controllerId, controllerId = this.named(cell);
      const cameraNumber = values['module.cameraNumber'] ?? values.cameraNumber;
      if (cameraCommands.includes(command) && !number(cameraNumber)) throw new Error('Enter a camera number from 1 to 999999');
      if (localCommands.includes(command)) {
        await this.acceptSelection(randomUUID(), async () => {
          if (!controllerId) return everyControllerMutations(await this.selection.current(execution.signal), this.plan, command, cameraNumber);
          const device = this.controller(cell);
          if (command === 'single-switch') return [{ kind: 'single', controllerId: device.id, enabled: 'toggle' }];
          if (command !== 'toggle-camera-enabled') return [{ kind: 'all', controllerId: device.id }];
          const rows = numberedCameras(this.plan.cameras, device.id, cameraNumber);
          if (!rows.length) throw new Error(`${device.name || 'This controller'} has no camera ${cameraNumber}`);
          if (rows.length === 1) return [{ kind: 'camera', controllerId: device.id, cameraId: rows[0]!.id, enabled: 'toggle' }];
          // Cameras that share the number go together, the way a key with no controller named ticks a number everywhere.
          const current = await this.selection.current(execution.signal);
          const enabled = !rows.every(row => current.enabled[row.id] === true);
          return rows.map(row => ({ kind: 'camera' as const, controllerId: device.id, cameraId: String(row.id), enabled }));
        }, execution.signal);
        return actionResult({ outcome: 'success', targets: [] }, execution);
      }
      if (groupCommands.includes(command)) {
        const named = groupOf(command, values);
        const label = commands.find(([id]) => id === command)![1];
        // In press order per controller, after any camera press already on its way there, so a toggle reads what the one before it set.
        const sent = await this.accept(controllerQueue(controllerId), async () => {
          await this.currentPlan(execution.signal);
          const device = this.controller(cell);
          if (!selectsCamera(device)) throw new Error(`${label} needs an RCP or Gateway`);
          const session = this.session(device);
          await this.ready(session, execution.signal);
          const before = session.snapshot();
          // Toggle group deselects only when the panel is in that group. A panel that hasn't said which group it is in
          // (it doesn't retain it) is taken as in none, so the press selects.
          const group = command === 'toggle-group' && this.selectedGroup(device.id, session) === named ? '' : named;
          // The operator's own group press wins over a group Select camera is still putting back.
          this.groupTurns.set(device.id, (this.groupTurns.get(device.id) ?? 0) + 1);
          await session.selectGroup(group, execution.signal);
          this.holdGroup(device.id, group, before.activeGroup, before.groupReports);
          execution.log({ level: 'info', stage: 'camera-result', message: `${String(device.name || device.serial)}: ${group ? `group ${group} selected` : 'group deselected'}` });
          return group;
        });
        return { status: 'success' as const, evidence: { kind: 'response' as const, summary: sent ? `RCP acknowledged group ${sent}` : 'RCP acknowledged leaving its group' } };
      }
      // A press settles which cameras it covers in order with ticks, so a tick just before it counts and one just after doesn't.
      const accepted = this.accept(SELECTION_QUEUE, async () => {
        await this.currentPlan(execution.signal);
        const device = this.controller(cell);
        if (command === 'select-camera' && !selectsCamera(device)) throw new Error('Select camera needs an RCP or Gateway');
        const rows = this.plan.cameras.filter(row => row.device === device.id);
        const specific = command === 'select-camera' || command === 'record-camera';
        // Only a press on the ticked cameras goes by the ticks. One that names its camera has nothing to read.
        const enabled = specific ? {} : (await this.selection.current(execution.signal)).enabled;
        // A press that names a camera number goes by what the controller reports over MQTT and nothing
        // else. The saved list is only kept current by reading the controller's web side, so it never
        // decides whether such a press goes. A row there only lends its identity, to settle a tie.
        const listed = numberedCameras(rows, device.id, cameraNumber);
        const named = (row?: RecordValue): RecordValue => ({ id: row ? row.id : `${device.id}:camera:#${cameraNumber}`, device: device.id, number: String(cameraNumber), elementKey: String(row?.elementKey ?? ''), unlisted: true });
        // Record camera on a number that two of the controller's cameras share rolls them both. The panel can only
        // select one camera, so Select camera still needs the controller to settle which.
        const targets: RecordValue[] = specific
          ? command === 'record-camera' && listed.length > 1 ? listed.map(named) : [named(listed.length === 1 ? listed[0] : undefined)]
          : rows.filter(row => enabled[row.id]);
        if (!targets.length) throw new Error('No cameras are enabled for Cyanview controls on this controller');
        // A tick that fails to save rolls back, so a press that counted it must not act on it. Later ticks don't matter here.
        const saved = this.selection.flush(device.id);
        void saved.catch(() => undefined);
        return { device, targets, saved };
      });
      // It then acts in press order per controller, so a slow configuration read can't let a later press overtake it.
      const { completion, asked } = await this.accept(controllerQueue(controllerId), async () => {
        const { device, targets, saved } = await accepted;
        // The press that only opens the White Balance dialog sends nothing yet.
        if (!(command === WB_DIALOG && fields.prompt === undefined)) this.note(targets, 'Sending…');
        const assertCurrent = (row?: RecordValue) => {
          const current = this.plan.devices.find(item => item.id === device.id);
          if (!current || current.serial !== device.serial || mqttHost(current) !== mqttHost(device))
            throw new Error('Controller changed after the command was accepted');
          if (row && !row.unlisted && !this.plan.cameras.some(item => item.id === row.id && item.elementKey === row.elementKey && item.number === row.number && this.appliedRow(item)))
            throw new Error('Camera changed after the command was accepted');
        };
        let session: RcpSession, captured: { row: RecordValue; target?: CyanViewCameraTarget; error?: string }[];
        try {
          await saved;
          assertCurrent();
          // A press goes over MQTT alone. Its topics already say which controller and which cameras
          // answered, so nothing else is read first.
          session = this.session(device);
          await this.ready(session, execution.signal);
          const ready = session;
          captured = targets.map(row => {
            try { return { row, target: this.capture(row, ready) }; }
            catch (error) { return { row, error: message(error) }; }
          });
        } catch (error) { this.note(targets, message(error)); throw error; }
        // Two saved rows can turn out to be one camera on the controller, which then gets one command, not two.
        const reached = new Set<string>(), repeats = captured.filter(({ target }) => target && (reached.has(target.address) || !reached.add(target.address)));
        if (repeats.length) { this.note(repeats.map(item => item.row), 'Sent once, with the other row for this camera'); captured = captured.filter(item => !repeats.includes(item)); }
        const connected = session;
        const nd = ndCommands.includes(command) ? this.ndPlan(command, captured) : null;
        if (nd) captured = nd.captured;
        if (baseGainCommands.includes(command))
          captured = this.leaveOut(captured, observation => observation.baseGain === null, 'No base gain on this camera', 'No checked camera on this controller reports a base gain');
        // White Balance: a press asks HubDash for the values; the dialog's Send comes back with them under `prompt`.
        const typed = command === WB_DIALOG ? this.typedWhiteBalance(fields.prompt) : null;
        if (command === WB_DIALOG && typed === null) {
          if (!this.context.publishEvent) throw new Error('This Hubble can’t show the White Balance dialog; update Hubble');
          const { prompt, asked } = this.whiteBalancePrompt(device, captured, id, fields);
          this.context.publishEvent(MODULE_PROMPT_CHANNEL, prompt as never);
          this.openWhiteBalance.set(String(device.id), { until: Date.now() + WB_DIALOG_MS, actionId: id, fields, prompt, text: JSON.stringify(prompt) });
          return { completion: Promise.resolve([]), asked };
        }
        // Send closed the dialog, so nothing refreshes it any more.
        if (typed) this.openWhiteBalance.delete(String(device.id));
        if (typed) captured = this.leaveOut(captured, observation => observation.wbTemp === null, 'No colour temperature on this camera', 'No enabled camera on this controller reports a colour temperature');
        const completion = Promise.all(captured.map(async ({ row, target, error }): Promise<RecordingTargetResult> => {
          const send = async (): Promise<RecordingTargetResult> => {
            const key = `${device.id}/${target?.address ?? row.id}`;
            try {
              if (!target) throw new Error(error);
              assertCurrent(row);
              if (command === 'select-camera') {
                const before = connected.snapshot();
                // A Cyanview RCP leaves its group when its camera changes. A panel in a group stays in it here: the
                // group goes back once the panel has switched, so the new camera is controlled with its group.
                const keep = before.activeCameraNumber === target.observation.number ? null : this.groupToKeep(device.id, connected, target);
                await connected.selectCamera(target.observation.number!, execution.signal);
                this.holdSelection(device.id, target.observation.number!, before.activeCameraNumber, before.activeCameraReports);
                if (keep) this.restoreGroup(device.id, connected, keep, before.activeCameraReports);
              } else if (command === 'record-camera') {
                // A tap only ever starts the camera. Stopping takes the 2-second hold, whose lane Hubble adds to the key.
                const tap = (execution.gesture ?? 'press') === 'press';
                const result = await this.recording.record({ key, session: connected, target }, tap ? 'start' : 'toggle', execution.signal, feedbackTimeout(targets.length, this.options.feedbackWait));
                return tap && result.evidence === 'noop' ? { ...result, message: 'Recording. Hold for 2 seconds to stop' } : result;
              } else if (command.startsWith('roll-') || command === 'stop-enabled-cameras') {
                return await this.recording.record({ key, session: connected, target }, command === 'roll-enabled-cameras' ? 'start' : command === 'stop-enabled-cameras' ? 'stop' : 'toggle', execution.signal, feedbackTimeout(targets.length, this.options.feedbackWait));
              } else if (typed) {
                return await this.sendWhiteBalance(row, connected, target, typed, execution.signal);
              } else if (nd) {
                await this.recording.deliver(() => connected.setNdClear(target, nd.clear, execution.signal), execution.signal);
                const wanted = nd.clear ? 'ND out' : 'ND in';
                return await this.ndReported(connected, target, nd.clear, execution.signal)
                  ? { target: row.id, outcome: 'success', evidence: 'confirmed', message: wanted }
                  : { target: row.id, outcome: 'failure', evidence: 'unconfirmed', message: `The camera hasn’t reported ${wanted}` };
              } else {
                await this.recording.deliver(() => steps[command]
                  ? connected.stepCameraParameter(target, steps[command]!, execution.signal)
                  : connected.saveWhiteBalancePreset(target, execution.signal), execution.signal);
              }
              return { target: row.id, outcome: 'success', evidence: 'delivered', message: 'Controller acknowledged delivery' };
            } catch (error) { return { target: row.id, outcome: 'failure', evidence: 'error', message: message(error) }; }
          };
          const result = await send();
          this.note([row], result.message);
          return result;
        }));
        return { completion, asked: undefined as string | undefined };
      });
      if (asked !== undefined) return { status: 'success' as const, evidence: { kind: 'local' as const, summary: asked } };
      const results = await completion;
      return actionResult({ outcome: results.every(result => result.outcome === 'success') ? 'success' : 'failure', targets: results }, execution);
    } catch (error) {
      return { status: 'failure' as const, category: execution.signal.aborted ? 'cancelled' as const : 'unavailable' as const, message: message(error).slice(0, 1000) };
    }
  }
  /**
   * Which cameras an ND press goes to, and which way. A connected camera that has never reported ND in/out has none,
   * so it is left out. ND In puts it in, ND Out takes it out, and the toggle takes it out of every camera when all of
   * them have it in, and otherwise puts it in, so one press brings them all the same way.
   */
  private ndPlan<T extends { row: RecordValue; target?: CyanViewCameraTarget }>(command: Command, captured: readonly T[]) {
    const left = this.leaveOut(captured, observation => observation.ndClear === null, 'No ND in/out on this camera', 'No checked camera on this controller has ND in/out');
    const known = left.flatMap(item => item.target?.observation.online === true && item.target.observation.ndClear !== null ? [item.target.observation.ndClear] : []);
    const clear = command === 'nd-out-enabled-cameras' || (command === 'nd-toggle-enabled-cameras' && known.length > 0 && known.every(value => !value));
    return { captured: left, clear };
  }
  /**
   * Leaves out the connected cameras that lack what a press needs, so a rig of mixed cameras can be pressed together,
   * and says so on each one. A press that leaves no camera is refused. A camera that isn't connected stays in and fails.
   */
  private leaveOut<T extends { row: RecordValue; target?: CyanViewCameraTarget }>(captured: readonly T[],
    lacks: (observation: CyanViewCameraTarget['observation']) => boolean, note: string, none: string): T[] {
    const without = captured.filter(item => item.target?.observation.online === true && lacks(item.target.observation));
    if (without.length) this.note(without.map(item => item.row), note);
    const left = captured.filter(item => !without.includes(item));
    if (!left.length) throw new Error(none);
    return left;
  }
  /** The temperature and tint typed in the White Balance dialog, or null on the press that opens it. */
  private typedWhiteBalance(prompt: unknown): { temperature: number; tint: number | null } | null {
    if (prompt === undefined) return null;
    const values = object(prompt), temperature = values.temperature, tint = values.tint;
    const whole = (value: unknown, range: { min: number; max: number }): value is number =>
      typeof value === 'number' && Number.isInteger(value) && value >= range.min && value <= range.max;
    if (!whole(temperature, WB_TEMP)) throw new Error(`Temperature must be from ${WB_TEMP.min} to ${WB_TEMP.max} K`);
    if (tint !== undefined && !whole(tint, WB_TINT)) throw new Error(`Tint must be from ${WB_TINT.min} to +${WB_TINT.max}`);
    return { temperature, tint: tint === undefined ? null : tint };
  }
  /**
   * The White Balance dialog for a controller's enabled cameras: each one's temperature and tint now, and what each will
   * get. A camera with no tint gets the temperature only; an offline one, or one with no temperature, gets nothing.
   * A press needs at least one camera to send to; a refresh (`previous`) keeps the last fields when none is left.
   */
  private whiteBalancePrompt<T extends { row: RecordValue; target?: CyanViewCameraTarget }>(device: RecordValue, captured: readonly T[], actionId: string, fields: ModuleValues, previous?: ModulePromptInput) {
    const cameras = captured.map(({ row, target }) => ({
      number: String(row.number), name: String(row.name || target?.observation.name || 'Camera'),
      online: target?.observation.online === true, temp: target?.observation.wbTemp ?? null, tint: target?.observation.wbTint ?? null,
    }));
    const receivers = cameras.filter(camera => camera.online && camera.temp !== null);
    if (!receivers.length && !previous) throw new Error('No enabled camera on this controller reports a colour temperature');
    const offline = cameras.filter(camera => !camera.online).map(camera => camera.number);
    const noTemp = cameras.filter(camera => camera.online && camera.temp === null).map(camera => camera.number);
    const noTint = receivers.filter(camera => camera.tint === null).map(camera => camera.number);
    const withTint = receivers.find(camera => camera.tint !== null);
    const clamp = (value: number, range: { min: number; max: number }) => Math.min(range.max, Math.max(range.min, Math.round(value)));
    const count = (n: number) => `${n} enabled camera${n === 1 ? '' : 's'}`;
    const prompt: ModulePromptInput = {
      key: `white-balance.${String(device.id)}`,
      title: 'White Balance',
      description: `Cyanview · ${String(device.name || device.serial || 'Controller')} · ${count(cameras.length)}`.slice(0, 200),
      icon: 'thermometer',
      fields: receivers.length ? [
        { id: 'temperature', label: 'Temperature', type: 'number', default: clamp(receivers[0]!.temp!, WB_TEMP), ...WB_TEMP, integer: true, unit: 'K', hint: `${WB_TEMP.min} to ${WB_TEMP.max}` },
        ...(withTint ? [{ id: 'tint', label: 'Tint', type: 'number' as const, default: clamp(withTint.tint! * 100, WB_TINT), ...WB_TINT, integer: true, hint: '−99 green to +99 magenta', optional: true }] : []),
      ] : previous!.fields,
      table: {
        label: 'Enabled cameras',
        columns: [{ id: 'number', label: '#' }, { id: 'camera', label: 'Camera' }, { id: 'now', label: 'Now' }, { id: 'tint', label: 'Tint' }],
        rows: cameras.slice(0, 64).map(camera => ({
          number: camera.number, camera: camera.name.slice(0, 80),
          now: !camera.online ? 'Offline' : camera.temp === null ? '—' : `${Math.round(camera.temp)} K`,
          tint: !camera.online || camera.temp === null ? '—' : camera.tint === null ? 'none' : signedTint(camera.tint),
        })),
      },
      notes: [
        ...(!receivers.length ? ['No checked camera reports a colour temperature, so Send has nothing to send to.'] : []),
        ...(withTint && noTint.length ? [`${cameraList(noTint)} ${noTint.length === 1 ? 'has' : 'have'} no tint, so ${noTint.length === 1 ? 'it gets' : 'they get'} the temperature only.`] : []),
        ...(noTemp.length ? [`${cameraList(noTemp)} ${noTemp.length === 1 ? 'reports' : 'report'} no colour temperature, so ${noTemp.length === 1 ? 'it gets' : 'they get'} nothing.`] : []),
        ...(offline.length ? [`${cameraList(offline)} ${offline.length === 1 ? 'is' : 'are'} offline, so ${offline.length === 1 ? 'it gets' : 'they get'} nothing.`] : []),
      ].map(note => note.slice(0, 200)).slice(0, 4),
      submitLabel: `Send to ${receivers.length} camera${receivers.length === 1 ? '' : 's'}`,
      answer: { actionId, fields: fields as never },
      expiresInMs: WB_DIALOG_MS,
    };
    return { prompt, asked: `Asked HubDash for a white balance for ${count(receivers.length)}` };
  }
  /** Keeps each open White Balance dialog on the cameras checked now and what they report, without touching what was typed. */
  private refreshWhiteBalance() {
    if (!this.openWhiteBalance.size || !this.context.publishEvent) return;
    const now = Date.now(), { enabled } = this.selection.snapshot();
    for (const [deviceId, open] of this.openWhiteBalance) {
      if (now >= open.until) { this.openWhiteBalance.delete(deviceId); continue; }
      const device = this.plan.devices.find(row => row.id === deviceId), session = this.sessions.get(deviceId);
      if (!device || !session || session.snapshot().phase !== 'ready') continue;
      const captured = this.plan.cameras.filter(row => row.device === deviceId && enabled[row.id]).map(row => {
        try { return { row, target: this.capture(row, session) }; } catch { return { row }; }
      });
      const { prompt } = this.whiteBalancePrompt(device, captured, open.actionId, open.fields, open.prompt);
      const text = JSON.stringify(prompt);
      if (text === open.text) continue;
      open.prompt = prompt; open.text = text;
      // Only refreshes the dialog: Hubble ignores it once the dialog has closed.
      this.context.publishEvent(MODULE_PROMPT_CHANNEL, { ...prompt, update: true } as never);
    }
  }
  /**
   * Moves one camera to the typed temperature and tint with the RCP's own `add` commands, by the difference from
   * where the camera reports it is, then waits for it to report the result.
   */
  private async sendWhiteBalance(row: RecordValue, session: RcpSession, target: CyanViewCameraTarget, typed: { temperature: number; tint: number | null }, signal: AbortSignal): Promise<RecordingTargetResult> {
    const before = session.observeTarget(target);
    const tempStep = Math.round(typed.temperature - before.wbTemp!);
    const tintNow = before.wbTint === null ? null : Math.round(before.wbTint * 100);
    const tintStep = typed.tint === null || tintNow === null ? 0 : typed.tint - tintNow;
    const describe = (temp: number | null, tint: number | null) => `${temp === null ? '—' : Math.round(temp)} K${tint === null || typed.tint === null ? '' : `, tint ${signedTint(tint)}`}`;
    if (tempStep === 0 && tintStep === 0) return { target: row.id, outcome: 'success', evidence: 'noop', message: `Already at ${describe(before.wbTemp, before.wbTint)}` };
    if (tempStep !== 0) await this.recording.deliver(() => session.addWhiteBalance(target, 'wb_temp', String(tempStep), signal), signal);
    if (tintStep !== 0) await this.recording.deliver(() => session.addWhiteBalance(target, 'wb_tint', (tintStep / 100).toFixed(6), signal), signal);
    // A camera may settle on its own nearest step, so within 10 K and half a tint step counts as there.
    const there = (now: CyanViewCameraTarget['observation']) =>
      now.wbTemp !== null && Math.abs(now.wbTemp - typed.temperature) <= 10 &&
      (tintStep === 0 || (now.wbTint !== null && Math.abs(now.wbTint * 100 - typed.tint!) < 0.5));
    const deadline = Date.now() + (this.options.whiteBalanceConfirmMs ?? WB_CONFIRM_MS);
    let now = session.observeTarget(target);
    while (!there(now) && Date.now() < deadline) { await delay(20, undefined, { signal }); now = session.observeTarget(target); }
    if (there(now)) return { target: row.id, outcome: 'success', evidence: 'confirmed', message: describe(now.wbTemp, now.wbTint) };
    if (now.wbTemp !== before.wbTemp || now.wbTint !== before.wbTint)
      return { target: row.id, outcome: 'success', evidence: 'delivered', message: `Camera settled at ${describe(now.wbTemp, now.wbTint)}` };
    return { target: row.id, outcome: 'failure', evidence: 'unconfirmed', message: 'The camera hasn’t reported the new colour temperature' };
  }
  /** Waits for the camera's own report of the ND state a press asked for. A camera already there has reported it. */
  private async ndReported(session: RcpSession, target: CyanViewCameraTarget, clear: boolean, signal: AbortSignal) {
    const deadline = Date.now() + (this.options.ndConfirmMs ?? ND_CONFIRM_MS);
    for (;;) {
      if (session.observeTarget(target).ndClear === clear) return true;
      if (Date.now() >= deadline) return false;
      await delay(20, undefined, { signal });
    }
  }
  /** The controller a key asks for: the project's Master RCP for a key that follows it, otherwise the one it names. */
  private named(controllerId: unknown) { return keyController(this.plan, controllerId); }
  private controller(asked: unknown) {
    const controllerId = this.named(asked);
    if (controllerId === MASTER_RCP) {
      const waiting = blankDeviceOf(this.plan, this.plan.master?.id);
      throw new Error(waiting ? `${waiting.name}, the Master RCP, isn’t here yet` : 'Choose a Master RCP on the Cyanview page');
    }
    const waiting = blankDeviceOf(this.plan, controllerId);
    if (waiting) throw new Error(`${waiting.name} isn’t here yet`);
    const device = this.plan.devices.find(row => row.id === controllerId && controlDevice(row));
    if (device) return device;
    const text = typeof asked === 'string' ? asked.trim() : '';
    if (keyControllers(this.plan, asked).length > 1) throw new Error(validIp(text) ? `More than one Cyanview controller has the address ${text}. Pick one in the Cyanview Controller cell` : `More than one Cyanview controller is called ${text}. Rename one on Cyanview’s Devices page, or pick one in the Cyanview Controller cell`);
    throw new Error('Choose a named Cyanview controller' + (text ? `: there is no ${text} in this project` : ''));
  }
  private accept<T>(controllerId: string, operation: () => Promise<T>): Promise<T> {
    const run = (this.acceptance.get(controllerId) ?? Promise.resolve()).then(operation);
    const tail = run.then(() => undefined, () => undefined);
    this.acceptance.set(controllerId, tail);
    void tail.then(() => { if (this.acceptance.get(controllerId) === tail) this.acceptance.delete(controllerId); });
    return run;
  }
  private appliedRow(row: RecordValue) {
    return !!row.elementKey && !row.isNew && number(Number(row.number)) && !(Array.isArray(row.dirty) && row.dirty.includes('number'));
  }
  private capture(row: RecordValue, session: RcpSession): CyanViewCameraTarget {
    if (!row.unlisted && !this.appliedRow(row)) throw new Error('Send or refresh this camera’s number before using Cyanview controls');
    // A press names a camera by number, so one deleted and added back under a new identity still answers.
    return session.captureCamera(Number(row.number), String(row.elementKey ?? ''));
  }
  private settleCameraWatch(id: string) {
    const watch = this.cameraWatches.get(id) ?? { text: '', settled: false };
    this.cameraWatches.set(id, watch);
    clearTimeout(watch.timer);
    watch.timer = setTimeout(() => {
      watch.timer = undefined;
      // What a session reads when it first connects is what was already there, not a change.
      if (!watch.settled) { watch.settled = true; return; }
      this.cameraChanges[id] = (this.cameraChanges[id] ?? 0) + 1;
      this.schedule();
    }, this.options.cameraSettleMs ?? (watch.settled ? 500 : 1500));
    watch.timer.unref?.();
  }
  private watchCameraSet(id: string) {
    const watch = this.cameraWatches.get(id), session = this.sessions.get(id);
    if (!watch || !session) return;
    const text = session.cameraObservations().filter(camera => camera.number !== null).map(camera => camera.address + '=' + camera.number).sort().join('|');
    if (text === watch.text) return;
    watch.text = text;
    this.settleCameraWatch(id);
  }
  private forgetCameraWatch(id: string) {
    clearTimeout(this.cameraWatches.get(id)?.timer);
    this.cameraWatches.delete(id);
  }
  private async ready(session: RcpSession, signal: AbortSignal) {
    const deadline = Date.now() + session.definition.requestTimeoutMs;
    while (session.snapshot().phase !== 'ready') {
      signal.throwIfAborted();
      if (Date.now() >= deadline) throw new Error(session.snapshot().lastError ?? 'Camera broker did not become ready');
      await delay(20, undefined, { signal });
    }
  }
  subscribe(subscriptions: readonly ModuleFeedbackSubscription[], signal: AbortSignal) {
    this.subscriptions = subscriptions; this.feedbackSignal = signal;
    this.feedbackSent.clear();
    this.emit();
  }
  /** Every managed RCP, RIO and Gateway is watched, whether or not anything needs it yet. Watching only subscribes; it sends nothing. */
  private observe() {
    if (this.stopped || (this.sample && !this.options.session)) return;
    for (const device of this.plan.devices) if (controlDevice(device)) this.session(device);
  }
  private feedback() {
    if (this.stopped || this.feedbackSignal?.aborted) return;
    // What only this module knows about each lane in Hubble's Button Matrix: the controllers and cameras its rows need that
    // cannot be reached now. The module itself is always ready, so without this the lane looks healthy either way.
    // A Hubble without these features refuses feedback that carries them, so each is sent only where Hubble has it; on an
    // older Hubble the lane and its rows are as they were before 0.7.0.
    const laneState = hostSupports(this.context, 'module-matrix-summary-v1'), cellStates = hostSupports(this.context, 'module-matrix-cell-states-v1');
    const lanes = new Map<string, { controllers: Map<string, string>; cameras: Map<string, string> }>();
    const columns: ModuleFeedbackSubscription[] = [];
    for (const subscription of this.subscriptions) {
      if (subscription.id !== 'camera-control') continue;
      const columnId = typeof subscription.fields?.actionColumnId === 'string' ? subscription.fields.actionColumnId : null;
      // The column's own subscription has no row: it carries the lane's state, sent after the rows.
      if (laneState && columnId !== null && subscription.fields?.actionId === moduleMatrixColumnActionId(columnId)) { columns.push(subscription); continue; }
      const values = object(subscription.fields?.values), command = String(values.actionType);
      // Text such as "Master" or "RCP 1" is shown as the controller it reaches, as a choice from the list is.
      const followsMaster = keyControllers(this.plan, values['module.controllerId'])[0] === MASTER_RCP;
      const device = this.plan.devices.find(row => row.id === this.named(values['module.controllerId']));
      // With no controller named, a selection action covers every controller.
      const everywhere = !values['module.controllerId'] && localCommands.includes(command);
      const devices = everywhere ? this.plan.devices.filter(controlDevice) : device ? [device] : [];
      const rows = this.plan.cameras.filter(row => devices.some(item => item.id === row.device));
      // A group key's Camera cell is its group's name, not a camera number.
      const groupRow = groupCommands.includes(command);
      const numbered = new Set(groupRow ? [] : devices.flatMap(item => numberedCameras(rows, item.id, values['module.cameraNumber'])));
      const matches = rows.filter(row => numbered.has(row));
      const resolved = matches.length > 0;
      const selected = this.selection.value();
      const session = device && this.sessions.get(device.id);
      const cells: RecordValue = {};
      const waiting = blankDeviceOf(this.plan, followsMaster ? this.plan.master?.id : this.named(values['module.controllerId']));
      if (followsMaster) cells['module.controllerId'] = { label: masterLabel(device, waiting), color: null };
      else if (device) cells['module.controllerId'] = { label: controllerName(device), color: null };
      else if (waiting) cells['module.controllerId'] = { label: notHereLabel(waiting), color: null };
      if (resolved) cells['module.cameraNumber'] = { label: `${matches[0]!.number} · ${matches[0]!.name || 'Camera'}`, color: null };
      if (groupRow && namedGroupCommands.includes(command)) {
        let name: string | null = null;
        try { name = groupOf(command, values); } catch { /* Nothing typed yet. */ }
        if (name !== null) cells['module.cameraNumber'] = { label: `Group ${name}`, color: null };
      }
      let active: boolean | null = null;
      // Recording and connection, reported as triggers beside the row's own state. Null is not known yet.
      let recording: boolean | null = null, connection: Connection | null = null, stopping = false;
      // Group rows: every one, or only some, of their cameras enabled or rolling.
      let all = false, some = false;
      if (command === 'toggle-camera-enabled' && resolved) active = matches.every(row => selected.enabled[row.id] === true);
      if (devices.length && command === 'enable-all-cameras') {
        active = rows.length > 0 && rows.every(row => selected.enabled[row.id]);
        all = active;
        some = !all && rows.some(row => selected.enabled[row.id]);
      }
      if (devices.length && command === 'single-switch') active = devices.every(item => selected.singleSwitch[item.id] === true);
      // A camera row's connection is the camera's own path. A controller being up says nothing about a camera it doesn't have.
      // With no controller named, a camera row follows that camera on every controller that has it: online when any of
      // them sees it online, Camera offline when any reaches its RIO, RIO offline when none does, and recording when any sees it roll.
      if (!device && cameraCommands.includes(command) && devices.length) {
        const seen = matches.flatMap(row => {
          const own = this.plan.devices.find(item => item.id === row.device), owner = own && this.sessions.get(own.id);
          if (!owner) return [];
          const { connection: found, target } = this.cameraReach(owner, Number(row.number)), observation = target?.observation;
          const reached = this.withoutRio(found, [row]);
          const usable = !!target && observation!.online === true && observation!.recording !== null && this.recording.usableObservation(`${own.id}/${target.address}`, target, observation!);
          return [{ connection: reached, recording: usable ? observation!.recording : null }];
        });
        // A number no controller has is not configured. Otherwise: online through any controller, Camera offline when
        // any reaches its RIO, RIO offline when none does, and not configured when no controller lists it.
        if (!matches.length) connection = devices.every(item => this.sessions.has(item.id)) ? 'not-configured' : null;
        else if (seen.length) connection = seen.some(item => item.connection === 'online') ? 'online'
          : seen.some(item => item.connection === 'camera-offline') ? 'camera-offline'
          : seen.some(item => item.connection === 'rio-offline') && seen.every(item => item.connection === 'rio-offline' || item.connection === 'not-configured') ? 'rio-offline'
          : seen.every(item => item.connection === 'not-configured') ? 'not-configured' : null;
        if (seen.some(item => item.recording === true)) recording = true;
        else if (seen.length && seen.every(item => item.recording === false)) recording = false;
      }
      // A camera row with a controller named follows its camera there, found by number the same way its press finds it, as reported over MQTT.
      const reach = device && cameraCommands.includes(command) ? this.cameraReach(session, Number(values['module.cameraNumber'])) : null;
      if (reach) connection = reach.connection;
      // A named controller with no camera under the number in the setup has nothing to reach, unless the controller has one.
      if (reach && !reach.target && !matches.length) connection = 'not-configured';
      if (reach) connection = this.withoutRio(connection, matches);
      // A key naming a controller the setup doesn't have, or with no controller to ask, has no camera set up behind it.
      if (cameraCommands.includes(command) && !device && !devices.length) connection = 'not-configured';
      if (session?.snapshot().phase === 'ready') {
        if (command === 'select-camera') {
          const current = this.selectedCamera(device!.id, session);
          if (current !== null) active = current === values['module.cameraNumber'];
        }
        if (litGroupCommands.includes(command)) {
          const current = this.selectedGroup(device!.id, session);
          let wanted: string | null = null;
          try { wanted = groupOf(command, values); } catch { /* No name yet, so the key can't say. */ }
          if (current !== null && wanted !== null) active = current === wanted;
        }
        if (reach?.target) {
          const target = reach.target, observation = target.observation;
          stopping = this.recording.isStopping(`${device!.id}/${target.address}`);
          if (observation.online === true && observation.recording !== null && this.recording.usableObservation(`${device!.id}/${target.address}`, target, observation)) {
            recording = observation.recording;
            if (command === 'record-camera') active = observation.recording;
          }
        }
        if (['roll-enabled-cameras', 'stop-enabled-cameras', 'roll-toggle-enabled-cameras'].includes(command)) {
          const enabled = rows.filter(row => selected.enabled[row.id]);
          const observations = enabled.map(row => {
            try {
              const target = session.captureCamera(Number(row.number));
              return this.appliedRow(row) && target.observation.online === true && this.recording.usableObservation(`${device!.id}/${target.address}`, target, target.observation) ? target.observation.recording : null;
            } catch { return null; }
          });
          if (observations.length && observations.every(value => value !== null))
            active = observations.every(value => value === (command !== 'stop-enabled-cameras'));
          all = observations.length > 0 && observations.every(value => value === true);
          some = !all && observations.some(value => value === true);
        }
        if (ndCommands.includes(command)) {
          // Only checked cameras with ND in/out count. One that is offline, or not reported yet, leaves the key unknown.
          const states = rows.filter(row => selected.enabled[row.id]).flatMap(row => {
            try {
              const observation = session.captureCamera(Number(row.number)).observation;
              if (observation.online === true && observation.ndClear === null) return [];
              return [this.appliedRow(row) && observation.online === true ? observation.ndClear : null];
            } catch { return [null]; }
          });
          if (states.length && states.every(value => value !== null))
            active = states.every(clear => clear === (command === 'nd-out-enabled-cameras'));
          all = states.length > 0 && states.every(clear => clear === false);
          some = !all && states.some(clear => clear === false);
        }
        if (baseGainCommands.includes(command)) {
          // Only checked cameras reporting Low or High count. One that is offline leaves the key unknown.
          const wanted = command === 'base-gain-up-enabled-cameras' ? 'high' : 'low';
          const states = rows.filter(row => selected.enabled[row.id]).flatMap(row => {
            try {
              const observation = session.captureCamera(Number(row.number)).observation;
              const base = observation.baseGain?.toLowerCase() ?? null;
              if (observation.online === true && base !== 'low' && base !== 'high') return [];
              return [this.appliedRow(row) && observation.online === true ? base : null];
            } catch { return [null]; }
          });
          if (states.length && states.every(value => value !== null)) active = states.every(base => base === wanted);
          all = states.length > 0 && states.every(base => base === wanted);
          some = states.some(base => base === 'low') && states.some(base => base === 'high');
        }
      }
      const observing = values.enabled !== false && values['module.feedbackEnabled'] === true && feedbackCommands.includes(command);
      const colors = String(values['module.feedbackColor'] || '#3A3A40 | #37A65B').split('|').map(color => color.trim()).filter(color => /^#[0-9a-f]{6}$/i.test(color));
      const state = !observing ? 'inactive' as const : active === null ? 'unavailable' as const : active ? 'active' as const : 'inactive' as const;
      // Each action reports its own triggers, as the matrix declares them.
      const own: Record<string, readonly (string | false)[]> = {
        'select-camera': [active === true && 'selected', recording === true && 'recording'],
        'select-group-all': [active === true && 'selected'],
        'select-group': [active === true && 'selected'],
        'toggle-group': [active === true && 'selected'],
        'record-camera': [stopping && 'stopping', recording === true && 'rolling'],
        'toggle-camera-enabled': [active === true && 'enabled', recording === true && 'recording'],
        'enable-all-cameras': [all && 'all-enabled', some && 'some-enabled'],
        'single-switch': [active === true && 'single-switch'],
      };
      for (const action of ['roll-enabled-cameras', 'stop-enabled-cameras', 'roll-toggle-enabled-cameras']) own[action] = [all && 'all-rolling', some && 'some-rolling'];
      for (const action of ndCommands) own[action] = [all && 'nd-in', some && 'some-nd-in'];
      own['base-gain-up-enabled-cameras'] = [all && 'base-high', some && 'base-mixed'];
      own['base-gain-down-enabled-cameras'] = [all && 'base-low', some && 'base-mixed'];
      const path = cameraCommands.includes(command) && connection !== null ? [connectionTrigger[connection]] : [];
      const triggers = !observing ? null : [...(own[command] ?? []), ...path].filter((id): id is string => typeof id === 'string');
      // A camera row whose controller or camera cannot be reached shows its saved values dimmed, with the reason. A controller
      // still connecting is not offline, and a row that is switched off, or names no camera, has nothing to reach.
      if (values.enabled !== false && cameraCommands.includes(command)) {
        const lane = columnId === null ? undefined : lanes.get(columnId) ?? lanes.set(columnId, { controllers: new Map(), cameras: new Map() }).get(columnId)!;
        const mark = (cell: string, reason: string) => { if (cellStates) cells[cell] = { color: null, ...object(cells[cell]), stale: { reason } }; };
        const clip = (text: string) => (text.length > 28 ? text.slice(0, 27) + '…' : text);
        const number = Number(values['module.cameraNumber']);
        if (device && session?.snapshot().phase === 'unavailable') {
          const name = clip(controllerName(device));
          mark('module.controllerId', name + ' is offline'); mark('module.cameraNumber', name + ' is offline');
          lane?.controllers.set(device.id, name);
        } else if (connection === 'camera-offline' || connection === 'rio-offline') {
          mark('module.cameraNumber', connection === 'rio-offline' ? 'RIO offline' : 'Camera offline');
          // Counted by number: a row that names no controller and one that names it are the same camera to the operator.
          if (Number.isFinite(number)) lane?.cameras.set(String(number), String(number));
        }
      }
      // Hubble with feedback triggers draws the key from `triggers`; the colour is for older hosts.
      const appearance = { cells, backgroundColor: !observing || active === null ? null : active ? colors.at(-1) ?? null : colors.length === 2 ? colors[0]! : null, triggers };
      // observedAt marks a change of state, not a heartbeat, so repeated camera traffic stays off the host.
      const signature = JSON.stringify([state, appearance]);
      if (this.feedbackSent.get(subscription) === signature) continue;
      this.feedbackSent.set(subscription, signature);
      this.context.publishFeedback({ ...subscription, state, observedAt: observing && active === null ? null : new Date().toISOString(), appearance });
    }
    for (const subscription of columns) {
      const found = lanes.get(String(subscription.fields?.actionColumnId)), controllers = [...(found?.controllers.values() ?? [])], cameras = [...(found?.cameras.values() ?? [])];
      const count = (items: string[], one: string, many: string) => items.length + ' ' + (items.length === 1 ? one : many) + ' offline';
      const lane = controllers.length
        ? { attention: count(controllers, 'controller', 'controllers'), warning: (controllers.length <= 2 ? controllers.join(' and ') : controllers.length + ' controllers') + ' offline' }
        : cameras.length
          ? { attention: count(cameras, 'camera', 'cameras'), warning: (cameras.length === 1 ? 'Camera ' + cameras[0] : cameras.length === 2 ? 'Cameras ' + cameras.join(' and ') : cameras.length + ' cameras') + ' offline' }
          : null;
      const signature = JSON.stringify(lane);
      if (this.feedbackSent.get(subscription) === signature) continue;
      this.feedbackSent.set(subscription, signature);
      this.context.publishFeedback({ ...subscription, state: 'unavailable', observedAt: null, appearance: { lane } });
    }
  }
  /** Shows an acknowledged Select camera press straight away, then lets the RCP's report take over. */
  private holdSelection(deviceId: string, camera: number, before: number | null, reports: number) {
    if (before === camera) return;
    const holdMs = this.options.selectHoldMs ?? SELECT_HOLD_MS;
    this.pendingSelection.set(deviceId, { camera, reports, until: Date.now() + holdMs });
    setTimeout(() => this.emit(), holdMs + 10).unref();
    this.emit();
  }
  /** The camera a controller has selected: an acknowledged press until the RCP reports a change, then its report. */
  private selectedCamera(deviceId: string, session: RcpSession): number | null {
    const snapshot = session.snapshot(), pending = this.pendingSelection.get(deviceId);
    // Any report from the RCP after the press, the same camera or another, decides from then on.
    if (pending && (Date.now() >= pending.until || snapshot.activeCameraReports !== pending.reports)) this.pendingSelection.delete(deviceId);
    return this.pendingSelection.get(deviceId)?.camera ?? snapshot.activeCameraNumber;
  }
  /** Shows an acknowledged group press straight away, then lets the panel's report take over. */
  private holdGroup(deviceId: string, group: string, before: string | null, reports: number) {
    // The panel already reports what was sent, so an earlier press's hold no longer stands for it.
    if (before === group) { if (this.pendingGroup.delete(deviceId)) this.emit(); return; }
    const holdMs = this.options.selectHoldMs ?? SELECT_HOLD_MS;
    this.pendingGroup.set(deviceId, { group, reports, until: Date.now() + holdMs });
    setTimeout(() => this.emit(), holdMs + 10).unref();
    this.emit();
  }
  /** The group a controller's panel controls ("" for none): an acknowledged press until the panel reports, then its report. */
  private selectedGroup(deviceId: string, session: RcpSession): string | null {
    const snapshot = session.snapshot(), pending = this.pendingGroup.get(deviceId);
    const reported = !!pending && snapshot.groupReports !== pending.reports && !(pending.keep && snapshot.activeGroup === '');
    if (pending && (Date.now() >= pending.until || reported)) this.pendingGroup.delete(deviceId);
    return this.pendingGroup.get(deviceId)?.group ?? snapshot.activeGroup;
  }
  /**
   * The group Select camera keeps the panel in: the one it is in now, unless the camera it goes to reports groups and
   * that isn't one of them. A camera that has reported none is taken as in it.
   */
  private groupToKeep(deviceId: string, session: RcpSession, target: CyanViewCameraTarget): string | null {
    const group = this.selectedGroup(deviceId, session);
    if (!group) return null;
    const groups = session.cameraGroupsOf(target.address);
    return groups === null || groups.includes(group) ? group : null;
  }
  /**
   * Puts the panel back in its group after Select camera. The RCP applies a camera change a moment after the command,
   * and leaves its group then, so a group sent with the camera would be lost: this waits for the panel to report its new
   * camera, and a little more for it to say it left the group, then sends the group. Should the panel leave it once more
   * as it finishes switching, the group goes once more. The key stays lit throughout. A newer group press, or another
   * Select camera, takes over from it.
   */
  private restoreGroup(deviceId: string, session: RcpSession, group: string, cameraReports: number) {
    const turn = (this.groupTurns.get(deviceId) ?? 0) + 1;
    this.groupTurns.set(deviceId, turn);
    const waitMs = this.options.groupRestoreWaitMs ?? GROUP_RESTORE_WAIT_MS, settleMs = this.options.groupSettleMs ?? GROUP_SETTLE_MS;
    this.pendingGroup.set(deviceId, { group, reports: session.snapshot().groupReports, until: Date.now() + waitMs + settleMs + GROUP_RECHECK_MS, keep: true });
    const current = () => !this.stopped && this.groupTurns.get(deviceId) === turn && this.sessions.get(deviceId) === session;
    void (async () => {
      for (const until = Date.now() + waitMs; current() && session.snapshot().activeCameraReports === cameraReports && Date.now() < until;) await delay(20);
      await delay(settleMs);
      if (!current()) return;
      let reports = session.snapshot().groupReports;
      await session.selectGroup(group);
      for (let again = true, until = Date.now() + GROUP_RECHECK_MS; current() && Date.now() < until;) {
        const now = session.snapshot();
        if (now.groupReports !== reports && now.activeGroup === group) return;
        if (now.groupReports !== reports && now.activeGroup === '' && again) { again = false; reports = now.groupReports; await session.selectGroup(group); continue; }
        await delay(20);
      }
    })().catch(error => this.context.log({ level: 'error', stage: 'group-restore', message: `Group ${group} wasn't put back: ${message(error)}`.slice(0, 1000) }))
      .finally(() => this.emit());
  }
  private emit() {
    if (this.stopped) return;
    this.observe();
    this.feedback();
    this.refreshWhiteBalance();
    const { sequence } = this.state();
    if (sequence !== this.publishedSequence) { this.publishedSequence = sequence; this.changed(); }
    this.saveCheckpoint();
  }
  /** Several camera messages can arrive at once. Reading them all before publishing is cheaper and shows the same result. */
  private schedule() {
    if (this.stopped || this.scheduled) return;
    this.scheduled = setImmediate(() => { this.scheduled = undefined; this.emit(); });
  }
  private saveCheckpoint() {
    if (!this.checkpoint) return;
    const checkpoint = this.recording.checkpoint(), text = JSON.stringify(checkpoint);
    if (text !== this.savedCheckpoint) { this.checkpoint.write(checkpoint); this.savedCheckpoint = text; }
  }
  async dispose() {
    if (this.stopped) return;
    this.stopped = true; for (const id of [...this.cameraWatches.keys()]) this.forgetCameraWatch(id); this.selection.dispose();
    if (this.scheduled) clearImmediate(this.scheduled);
    await this.recording.dispose();
    for (const session of this.sessions.values()) session.stop();
    this.sessions.clear();
    await this.selection.flush().catch(() => undefined);
    this.checkpoint?.write(this.recording.checkpoint(), true);
  }
}
