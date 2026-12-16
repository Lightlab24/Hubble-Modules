import { randomUUID } from "node:crypto";
import { createConnection, type Socket } from "node:net";
import { cameraCapability, parseRecordMode } from "./recording-capabilities.js";
import { type CyanViewRcpConnectionDefinition } from "./config.js";

export interface CyanViewCameraObservation {
  readonly address: string;
  readonly number: number | null;
  readonly name: string;
  readonly online: boolean | null;
  /** Whether the external lens controller answers, or null where the camera reports none. */
  readonly lensOnline: boolean | null;
  readonly recording: boolean | null;
  readonly recordingLocked: boolean;
  readonly recordingSequence: number;
  readonly variableNd: boolean;
  /** The camera's ND in/out: true when clear (ND out), false when ND is in, null when it has never reported one. */
  readonly ndClear: boolean | null;
  /** The camera's `proc_priority` (camera or post processor first, post processor used), or null when never reported. */
  readonly procPriority: number | null;
  /** The colour temperature the camera is set to, in kelvin, or null when it has never reported one. */
  readonly wbTemp: number | null;
  /** The camera's tint as Cyanview reports it (0.99 is +99), or null when it has never reported one. */
  readonly wbTint: number | null;
  readonly baseGain: string | null;
  readonly model: string;
  readonly recordMode: "rec-stop" | "toggle" | null;
  readonly persistentLock: boolean;
  readonly volatileLock: boolean;
}
export interface CyanViewCameraParameterStep {
  readonly parameter: "nd_filter" | "master_gain" | "gain_mode";
  readonly direction: "next" | "prev";
}
export interface CyanViewCameraTarget {
  readonly address: string;
  readonly generation: number;
  readonly observation: CyanViewCameraObservation;
}

export type CyanViewRcpConnectionErrorCode =
  | "cyanview_unconfigured"
  | "cyanview_unavailable"
  | "cyanview_timeout"
  | "cyanview_camera_not_found"
  | "cyanview_invalid_request"
  | "cyanview_protocol_error";

export class CyanViewRcpConnectionError extends Error {
  override readonly name = "CyanViewRcpConnectionError";
  constructor(
    readonly code: CyanViewRcpConnectionErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export interface ManagedCyanViewRcpConnectionSnapshot {
  readonly definition: CyanViewRcpConnectionDefinition;
  readonly phase: "checking" | "ready" | "unavailable";
  readonly panelId: string | null;
  readonly activeCameraNumber: number | null;
  /** Counts the RCP's active-camera reports, so a repeat of the same camera still shows it reported. */
  readonly activeCameraReports: number;
  /** The group the RCP's panel controls, "" for none, or null until it reports one: the panel doesn't retain it. */
  readonly activeGroup: string | null;
  /** Counts the panel's group reports, as `activeCameraReports` does camera ones. */
  readonly groupReports: number;
  readonly lastEventAt: string | null;
  readonly lastError: string | null;
  /** Null until the first attempt settles, so "hasn't answered yet" stays apart from "didn't answer". */
  readonly reachable: boolean | null;
}
const FILTERS = [
  "+/+/rcp/status/volatile/active_camera",
  // The group the panel controls, which it publishes as it changes and doesn't retain.
  "+/+/rcp/status/volatile/group",
  "+/+/rcp_helper/status/volatile/control",
  "+/+/camhead/status/persist/number",
  // Panel settings (MENU > SYSTEM > SETTINGS, ASSIGN) and the iris joystick's, and each one's firmware version.
  "+/+/rcp/status/persist/#",
  "+/+/ij/status/persist/#",
  "+/+/rcp/status/volatile/version/soft",
  "+/+/ij/status/volatile/version/soft",
  // The unit's CyanOS, which the panel's own software version doesn't follow.
  "+/+/system/status/volatile/OSVersion",
  // How long it has been up, and how often its software restarted since.
  "+/+/system/status/volatile/Uptime",
  "+/+/system/status/volatile/AppRestarts",
] as const;
const MAX_PACKET_BYTES = 262_144;
const MAX_ENTITIES = 1_024;
/** `18:18:58`, with days before it once there are some, in ms. Null for anything else. */
export function uptimeMs(text: string): number | null {
  const found = /^(?:(\d+)\s*(?:d|days?|-)[,\s]*)?(\d+):(\d{2}):(\d{2})$/u.exec(text.trim());
  return found ? ((Number(found[1] ?? 0) * 24 + Number(found[2])) * 3600 + Number(found[3]) * 60 + Number(found[4])) * 1000 : null;
}
let nextGeneration = 0;

function mqttText(value: string): Buffer {
  const bytes = Buffer.from(value, "utf8");
  const length = Buffer.alloc(2);
  length.writeUInt16BE(bytes.length);
  return Buffer.concat([length, bytes]);
}
function packet(header: number, payload: Buffer = Buffer.alloc(0)): Buffer {
  let remaining = payload.length;
  const length: number[] = [];
  do {
    let byte = remaining % 128;
    remaining = Math.floor(remaining / 128);
    if (remaining > 0) byte |= 128;
    length.push(byte);
  } while (remaining > 0);
  return Buffer.concat([Buffer.from([header, ...length]), payload]);
}
function unavailable(
  message = "CyanView RCP is unavailable",
): CyanViewRcpConnectionError {
  return new CyanViewRcpConnectionError("cyanview_unavailable", message);
}
interface Panel {
  activeCamera: string | null;
  online: boolean | null;
  /** "" for no group, null until the panel reports one. */
  group: string | null;
}
interface PanelSettings {
  values: Map<string, string>;
  version: string | null;
  joystickVersion: string | null;
}
/** One RCP panel's settings as it published them: `rcp/<key>` or `ij/<key>` to the payload, and its firmware versions. */
export interface PanelSettingsSnapshot {
  readonly panel: string;
  readonly values: Readonly<Record<string, string>>;
  /** The panel's own software (`rcp/status/volatile/version/soft`), which isn't CyanOS's version: rc4 runs panel software rc3. */
  readonly version: string | null;
  readonly joystickVersion: string | null;
  /** The unit's CyanOS, as `<host>/<host>/system/status/volatile/OSVersion` gives it (`CyanOS 26.11.1rc4`). */
  readonly osVersion: string | null;
  /** The camera this panel has selected, by its id: what Camlock locks the joystick to. */
  readonly activeCamera: string | null;
}
interface PendingCommand {
  readonly resolve: () => void;
  readonly reject: (error: Error) => void;
  readonly cleanup: () => void;
}

/** A bounded MQTT 3.1.1 session for the RCP's anonymous LAN broker. Commands are never retained or replayed. */
export class RcpSession {
  definition: CyanViewRcpConnectionDefinition;
  #socket: Socket | undefined;
  #buffer: Buffer = Buffer.alloc(0);
  #connected = false;
  #fallback = false;
  #subscribed = false;
  #stopped = false;
  #awaitingPing = false;
  #reconnect: ReturnType<typeof setTimeout> | undefined;
  #heartbeat: ReturnType<typeof setInterval> | undefined;
  #discovery: ReturnType<typeof setTimeout> | undefined;
  #panels = new Map<string, Panel>();
  #settings = new Map<string, PanelSettings>();
  // How many times the broker has accepted this session. A firmware install waits for a later one before it reads the panel again.
  #connections = 0;
  /** Each unit's CyanOS, by its host: `<host>/<host>/system/status/volatile/OSVersion`. */
  #systems = new Map<string, string>();
  #uptimes = new Map<string, { startedAt: number; restarts: number | null }>();
  /**
   * Cameras that were deleted. A controller keeps everything they last reported until it restarts (261 of them were on RIO
   * 33-156 on Dec 16, 2026), and they would fill up the room for the ones that are there.
   */
  #gone = new Set<string>();
  #cameras = new Map<string, number>();
  /** Each camera's groups as it reports them (`camhead/status/volatile/groups`, such as "All,1"). */
  #cameraGroups = new Map<string, readonly string[]>();
  #feedback = new Map<string, CyanViewCameraObservation>();
  #sequence = 0;
  #generation = nextGeneration++;
  #pending = new Map<number, PendingCommand>();
  #nextPacketId = 2;
  #phase: ManagedCyanViewRcpConnectionSnapshot["phase"] = "checking";
  #lastError: string | null = null;
  #lastEventAt: string | null = null;
  #activeCameraReports = 0;
  #groupReports = 0;
  #reachable: boolean | null = null;

  constructor(
    definition: CyanViewRcpConnectionDefinition,
    private readonly changed: () => void,
    private readonly cameraFeedback = true,
    private readonly connectSocket = (host: string, port: number): Socket => createConnection({ host, port }),
  ) {
    this.definition = definition;
    this.connect();
  }

  snapshot(): ManagedCyanViewRcpConnectionSnapshot {
    const selected = this.selectedPanel();
    return Object.freeze({
      definition: this.definition,
      phase: this.#phase,
      panelId:
        this.#phase === "ready" ? (selected?.[0].split("/")[1] ?? null) : null,
      activeCameraNumber:
        this.#phase === "ready" &&
        selected !== null &&
        selected[1].activeCamera !== null
          ? (this.#cameras.get(
              `${selected[0].slice(0, selected[0].indexOf("/"))}/${selected[1].activeCamera}`,
            ) ?? null)
          : null,
      activeCameraReports: this.#activeCameraReports,
      activeGroup:
        this.#phase === "ready" && selected !== null ? selected[1].group : null,
      groupReports: this.#groupReports,
      lastEventAt: this.#lastEventAt,
      lastError: this.#lastError,
      reachable: this.#reachable,
    });
  }

  cameraObservations(): readonly CyanViewCameraObservation[] {
    return [...this.#feedback.values()];
  }

  /** Whether this controller lists a camera under the number, or null until its camera list has settled. */
  listsCamera(cameraNumber: number): boolean | null {
    const root = this.cameraRoot();
    if (this.#phase !== "ready" || !this.#subscribed || !root) return null;
    return this.cameraObservations().some(
      (camera) => camera.number === cameraNumber && camera.address.startsWith(root + "/"),
    );
  }

  captureCamera(cameraNumber: number, entity = ""): CyanViewCameraTarget {
    const root = this.requireRoot();
    const matches = this.cameraObservations().filter(
      (camera) => camera.number === cameraNumber && camera.address.startsWith(root + '/'),
    );
    // The same number twice means a deleted camera's entry is still around. The saved identity
    // settles it if it is one of them, and otherwise whichever one is online.
    const exact = matches.filter((camera) => camera.address === root + "/" + entity);
    const online = matches.filter((camera) => camera.online === true);
    const observation = matches.length === 1 ? matches[0] : exact.length === 1 ? exact[0] : online.length === 1 ? online[0] : undefined;
    if (!observation)
      throw unavailable(
        matches.length
          ? "Camera number is ambiguous on this RCP"
          : "Camera number was not found on this RCP",
      );
    return {
      address: observation.address,
      generation: this.#generation,
      observation,
    };
  }

  observeTarget(target: CyanViewCameraTarget): CyanViewCameraObservation {
    return this.requireCameraTarget(target);
  }

  async sendCameraCommand(
    target: CyanViewCameraTarget,
    value: "Rec" | "Stop" | "RecToggle",
    signal?: AbortSignal,
    submitted?: () => void,
  ): Promise<void> {
    const current = this.requireCameraTarget(target);
    if (current.recordingLocked)
      throw unavailable("Camera recording is locked");
    await this.publishCommand(
      `${target.address}/camhead/action/set/keyboard`,
      value,
      signal,
      submitted,
    );
  }

  async stepCameraParameter(
    target: CyanViewCameraTarget,
    step: CyanViewCameraParameterStep,
    signal?: AbortSignal,
  ): Promise<void> {
    const current = this.requireCameraTarget(target);
    if (step.parameter === "gain_mode" && !current.baseGain)
      throw unavailable("Camera has not reported Base Gain support");
    // CyanView reports nd_filter_clear only for variable ND. Those cameras use
    // multiplicative adjustments; other cameras step through their available values.
    const variableNd = step.parameter === "nd_filter" && current.variableNd;
    await this.publishCommand(
      `${target.address}/camhead/action/${variableNd ? "mult" : step.direction}/${step.parameter}`,
      variableNd ? (step.direction === "next" ? "2" : "0.5") : "",
      signal,
    );
  }

  /**
   * Puts the ND in (clear false) or takes it out (clear true). The topic and payloads are what RCP 1's own panel sent
   * for camera 1, a Sony Burano, on Nov 18 2026: "0" put the ND in, "1" took it out, and the camera reported each about
   * 65 ms later. Only a camera that reports ND in/out is sent one.
   */
  async setNdClear(
    target: CyanViewCameraTarget,
    clear: boolean,
    signal?: AbortSignal,
  ): Promise<void> {
    const current = this.requireCameraTarget(target);
    if (current.ndClear === null)
      throw unavailable("Camera has not reported ND in/out");
    await this.publishCommand(
      `${target.address}/camhead/action/set/nd_filter_clear`,
      clear ? "1" : "0",
      signal,
    );
  }

  /**
   * Sets a camera's `proc_priority` number, as the panel's Proc/VP4 › Priority page does when a box is clicked. Only a
   * camera that reports one is sent one.
   */
  async setProcPriority(
    target: CyanViewCameraTarget,
    value: number,
    signal?: AbortSignal,
  ): Promise<void> {
    const current = this.requireCameraTarget(target);
    if (current.procPriority === null)
      throw unavailable("Camera has not reported its post processor priority");
    if (!Number.isInteger(value) || value < 0 || value > 255)
      throw new CyanViewRcpConnectionError("cyanview_invalid_request", "Priority must be a whole number from 0 to 255");
    await this.publishCommand(
      `${target.address}/camhead/action/set/proc_priority`,
      String(value),
      signal,
    );
  }

  /**
   * Moves the colour temperature or tint by an amount, the way RCP 1's own panel does for camera 1,
   * a Burano (Nov 18 2026): `action/add/wb_temp` with signed kelvin, `action/add/wb_tint` with a
   * signed amount such as -0.010000. The camera reports the new `wb_temp` or `wb_tint` about
   * 150 ms later. Only a camera that reports it is sent one.
   */
  async addWhiteBalance(
    target: CyanViewCameraTarget,
    field: "wb_temp" | "wb_tint",
    amount: string,
    signal?: AbortSignal,
  ): Promise<void> {
    const current = this.requireCameraTarget(target);
    if ((field === "wb_temp" ? current.wbTemp : current.wbTint) === null)
      throw unavailable(field === "wb_temp" ? "Camera has not reported a colour temperature" : "Camera has not reported a tint");
    await this.publishCommand(`${target.address}/camhead/action/add/${field}`, amount, signal);
  }

  async saveWhiteBalancePreset(
    target: CyanViewCameraTarget,
    signal?: AbortSignal,
  ): Promise<void> {
    const current = this.requireCameraTarget(target);
    if (!/^(?:Sony\s+)?Venice(?:\s+2)?$/iu.test(current.model.trim()))
      throw unavailable("Add preset is supported only for Sony VENICE cameras");
    // Verified from two operator-triggered VENICE Add preset presses. This stores
    // the camera's current white balance; it does not select a WB memory or run AWB.
    await this.publishCommand(
      `${target.address}/camhead/action/set/keyboard`,
      "addWB",
      signal,
    );
  }

  private requireCameraTarget(
    target: CyanViewCameraTarget,
  ): CyanViewCameraObservation {
    if (!this.#subscribed || target.generation !== this.#generation)
      throw unavailable(
        "RCP disconnected after the command was accepted; command was not replayed",
      );
    const current = this.#feedback.get(target.address);
    if (current?.online !== true)
      throw unavailable("Camera isn't connected, so nothing was sent");
    if (current.number !== target.observation.number)
      throw unavailable('Camera number changed after the command was accepted');
    return current;
  }

  /**
   * Sets the group the panel controls, or clears it with "". The panel keeps a name of up to 15 characters and confirms
   * with `rcp/status/volatile/group`. A name that isn't one of the cameras' groups is still set and controls none of them.
   */
  async selectGroup(group: string, signal?: AbortSignal): Promise<void> {
    if (group.length > 15 || /[\u0000-\u001f#+\/]/u.test(group))
      throw new CyanViewRcpConnectionError(
        "cyanview_invalid_request",
        "A group name is up to 15 characters, without / # or +",
      );
    const panel = this.requirePanel();
    await this.publishCommand(`${panel}/rcp/action/set/group`, group, signal);
  }

  /** A camera's groups as it reports them, by its address (`<root>/<camera>`), or null when it hasn't reported any. */
  cameraGroupsOf(address: string): readonly string[] | null {
    return this.#cameraGroups.get(address) ?? null;
  }

  /** The groups this controller's numbered cameras report, with how many cameras are in each, in the order first seen. */
  cameraGroups(): ReadonlyMap<string, number> {
    const root = this.cameraRoot();
    const groups = new Map<string, number>();
    if (root === null) return groups;
    for (const [key, names] of this.#cameraGroups) {
      if (!key.startsWith(root + "/") || !this.#cameras.has(key)) continue;
      for (const name of names) groups.set(name, (groups.get(name) ?? 0) + 1);
    }
    return groups;
  }

  async selectCamera(
    cameraNumber: number,
    signal?: AbortSignal,
  ): Promise<void> {
    const { panel } = this.cameraTarget(cameraNumber);
    await this.publishCommand(
      `${panel}/rcp/action/set/active_camera_number`,
      String(cameraNumber),
      signal,
    );
  }

  private requirePanel(): string {
    const selected = this.selectedPanel();
    // A connected controller that has reported no single RCP panel has nothing for Select camera to switch.
    if (this.#phase === "ready" && this.#socket !== undefined && selected === null)
      throw unavailable("No single RCP panel has reported on this controller");
    if (
      this.#phase !== "ready" ||
      selected === null ||
      this.#socket === undefined || selected[1].online === false
    ) {
      throw unavailable(this.#lastError ?? undefined);
    }
    return selected[0];
  }

  private cameraRoot(): string | null {
    const roots = [...new Set([...this.#cameras.keys()].map(key => key.split('/')[0]!))];
    const matching = roots.find(root => root.toLowerCase() === this.definition.serial?.toLowerCase());
    return matching ?? (roots.length === 1 && !this.otherController(roots[0]!) ? roots[0]! : null);
  }

  // A controller's topics start with its own serial. A lone root that is some other serial means
  // this address reached a different controller, which two devices sharing an address can do.
  private otherController(root: string): boolean {
    const serial = this.definition.serial?.toLowerCase();
    return !!serial && /^cy-[a-z]+-\d+-\d+$/iu.test(root) && root.toLowerCase() !== serial;
  }

  private requireRoot(): string {
    const root = this.cameraRoot();
    if (this.#phase !== 'ready' || !this.#subscribed || !root)
      throw unavailable(this.#lastError ?? 'Camera broker is unavailable');
    return root;
  }

  private cameraTarget(cameraNumber: number): {
    panel: string;
    camera: string;
  } {
    if (
      !Number.isSafeInteger(cameraNumber) ||
      cameraNumber < 1 ||
      cameraNumber > 999_999
    ) {
      throw new CyanViewRcpConnectionError(
        "cyanview_invalid_request",
        "Enter a camera number from 1 to 999999",
      );
    }
    const panel = this.requirePanel();
    const root = panel.slice(0, panel.indexOf("/"));
    const cameras = [...this.#cameras].filter(
      ([id, number]) => id.startsWith(`${root}/`) && number === cameraNumber,
    );
    const camera = cameras[0]?.[0];
    if (camera === undefined)
      throw new CyanViewRcpConnectionError(
        "cyanview_camera_not_found",
        "The requested camera number was not found on this RCP",
      );
    if (cameras.length !== 1)
      throw new CyanViewRcpConnectionError(
        "cyanview_invalid_request",
        "More than one camera uses the requested number on this RCP",
      );
    return { panel, camera };
  }

  private publishCommand(
    topic: string,
    value: string,
    signal?: AbortSignal,
    submitted?: () => void,
  ): Promise<void> {
    if (signal?.aborted === true)
      return Promise.reject(unavailable("CyanView RCP command was cancelled"));
    if (this.#pending.size >= 16)
      return Promise.reject(
        unavailable("CyanView RCP has too many pending commands"),
      );
    const id = this.#nextPacketId;
    this.#nextPacketId = id === 65_535 ? 2 : id + 1;
    const idBytes = Buffer.alloc(2);
    idBytes.writeUInt16BE(id);
    return new Promise<void>((resolve, reject) => {
      const finish = (error: Error) => {
        const pending = this.#pending.get(id);
        if (pending === undefined) return;
        this.#pending.delete(id);
        pending.cleanup();
        reject(error);
      };
      const timer = setTimeout(() => {
        finish(
          new CyanViewRcpConnectionError(
            "cyanview_timeout",
            "CyanView RCP did not acknowledge the command before the timeout",
          ),
        );
      }, this.definition.requestTimeoutMs);
      timer.unref();
      const abort = () => {
        finish(unavailable("CyanView RCP command was cancelled"));
      };
      this.#pending.set(id, {
        resolve,
        reject,
        cleanup: () => {
          clearTimeout(timer);
          signal?.removeEventListener("abort", abort);
        },
      });
      signal?.addEventListener("abort", abort, { once: true });
      // Mark the write boundary before attempting delivery; failure after this point is uncertain.
      submitted?.();
      // QoS 1 acknowledges delivery to the broker. Only incoming status changes drive feedback.
      this.#socket?.write(
        packet(
          0x32,
          Buffer.concat([mqttText(topic), idBytes, Buffer.from(value)]),
        ),
      );
    });
  }

  refresh(): void {
    this.disconnect(unavailable("Refreshing CyanView RCP connection"));
    clearTimeout(this.#reconnect);
    this.#fallback = false;
    this.#phase = "checking";
    this.#lastError = null;
    this.#reachable = null;
    this.connect();
    this.changed();
  }

  stop(): void {
    this.#stopped = true;
    this.disconnect(unavailable("CyanView RCP connection was removed"));
    clearTimeout(this.#reconnect);
  }

  private connect(): void {
    if (this.#stopped) return;
    const host = this.host.replace(/^\[|\]$/gu, "");
    const socket = this.connectSocket(host, this.definition.port);
    this.#socket = socket;
    socket.setNoDelay(true);
    socket.setTimeout(this.definition.requestTimeoutMs);
    socket.on("connect", () => {
      if (this.#socket !== socket) return;
      socket.write(
        packet(
          0x10,
          Buffer.concat([
            mqttText("MQTT"),
            Buffer.from([4, 2, 0, 20]),
            mqttText(`hubble-${randomUUID()}`),
          ]),
        ),
      );
    });
    socket.on("data", (data) => {
      if (this.#socket !== socket) return;
      try {
        this.receive(data);
      } catch {
        this.disconnect(
          new CyanViewRcpConnectionError(
            "cyanview_protocol_error",
            "CyanView RCP returned an invalid MQTT response",
          ),
        );
      }
    });
    socket.on("timeout", () => {
      if (this.#socket === socket)
        this.disconnect(
          new CyanViewRcpConnectionError(
            "cyanview_timeout",
            "CyanView RCP connection timed out",
          ),
        );
    });
    socket.on("error", () => {
      if (this.#socket === socket) this.disconnect(unavailable());
    });
    socket.on("close", () => {
      if (this.#socket === socket) this.disconnect(unavailable());
    });
  }

  /** The address the open connection, or the next attempt, uses. */
  get host(): string {
    return this.#fallback && this.definition.fallbackHost ? this.definition.fallbackHost : this.definition.host;
  }

  private disconnect(error: CyanViewRcpConnectionError): void {
    // The base address comes first. An attempt that never connected hands the next one to the other
    // address, and a connection that was up and dropped starts again at the base.
    const other = this.definition.fallbackHost;
    this.#fallback = !this.#connected && !this.#fallback && Boolean(other) && other !== this.definition.host;
    const socket = this.#socket;
    this.#socket = undefined;
    socket?.destroy();
    clearInterval(this.#heartbeat);
    clearTimeout(this.#discovery);
    this.#discovery = undefined;
    this.#connected = false;
    this.#subscribed = false;
    this.#awaitingPing = false;
    this.#buffer = Buffer.alloc(0);
    this.#panels.clear();
    this.#cameras.clear();
    this.#cameraGroups.clear();
    this.#feedback.clear();
    this.#generation = nextGeneration++;
    for (const pending of this.#pending.values()) {
      pending.cleanup();
      pending.reject(error);
    }
    this.#pending.clear();
    this.#phase = "unavailable";
    this.#lastError = error.message;
    this.#reachable = false;
    this.#lastEventAt = new Date().toISOString();
    this.changed();
    clearTimeout(this.#reconnect);
    if (!this.#stopped) {
      this.#reconnect = setTimeout(() => {
        this.connect();
      }, 2_000);
      this.#reconnect.unref();
    }
  }

  private receive(data: Buffer): void {
    if (this.#buffer.length + data.length > MAX_PACKET_BYTES)
      throw new Error("packet too large");
    this.#buffer = Buffer.concat([this.#buffer, data]);
    while (this.#buffer.length >= 2) {
      let length = 0;
      let offset = 1;
      let multiplier = 1;
      for (;;) {
        const byte = this.#buffer[offset];
        if (byte === undefined) return;
        length += (byte & 127) * multiplier;
        offset += 1;
        if (length > MAX_PACKET_BYTES) throw new Error("packet too large");
        if ((byte & 128) === 0) break;
        if (offset === 5) throw new Error("invalid packet length");
        multiplier *= 128;
      }
      if (this.#buffer.length < offset + length) return;
      const header = this.#buffer.readUInt8(0);
      const body = this.#buffer.subarray(offset, offset + length);
      this.#buffer = this.#buffer.subarray(offset + length);
      this.handlePacket(header, body);
    }
  }

  private handlePacket(header: number, body: Buffer): void {
    if (header === 0x20) {
      if (
        this.#connected ||
        body.length !== 2 ||
        body[0] !== 0 ||
        body[1] !== 0
      )
        throw new Error("connection refused");
      this.#connected = true;
      this.#connections++;
      // A panel keeps its settings as retained topics on its own broker, and a firmware install can start them afresh.
      // What it held before this connection is forgotten, so a setting it no longer publishes isn't shown, or written on.
      this.#settings.clear();
      this.#systems.clear();
      this.#uptimes.clear();
      this.#gone.clear();
      this.#socket?.write(
        packet(
          0x82,
          Buffer.concat([
            Buffer.from([0, 1]),
            ...FILTERS.map((filter) =>
              this.cameraFeedback && filter.endsWith("/number")
                ? "+/+/camhead/status/#"
                : filter,
            ).flatMap((filter) => [mqttText(filter), Buffer.from([0])]),
          ]),
        ),
      );
      return;
    }
    if (!this.#connected) throw new Error("missing CONNACK");
    if (header === 0x90) {
      if (
        this.#subscribed ||
        body.length !== FILTERS.length + 2 ||
        body.readUInt16BE(0) !== 1 ||
        body.subarray(2).some((value) => value !== 0)
      )
        throw new Error("subscription refused");
      this.#subscribed = true;
      this.#reachable = true;
      this.#socket?.setTimeout(0);
      this.#heartbeat = setInterval(() => {
        if (this.#awaitingPing) {
          this.disconnect(unavailable("CyanView RCP stopped responding"));
          return;
        }
        this.#awaitingPing = true;
        this.#socket?.write(packet(0xc0));
      }, 10_000);
      this.#heartbeat.unref();
      this.updateState();
      return;
    }
    if (header === 0xd0 && body.length === 0) {
      this.#awaitingPing = false;
      return;
    }
    if (header === 0x40 && body.length === 2) {
      const id = body.readUInt16BE(0);
      const pending = this.#pending.get(id);
      if (pending !== undefined) {
        this.#pending.delete(id);
        pending.cleanup();
        pending.resolve();
      }
      return;
    }
    if (header >> 4 !== 3 || body.length < 2)
      throw new Error("unexpected MQTT packet");
    const qos = (header >> 1) & 3;
    if (qos > 1) throw new Error("unsupported QoS");
    const topicLength = body.readUInt16BE(0);
    const payloadOffset = topicLength + 2 + (qos === 1 ? 2 : 0);
    if (topicLength === 0 || body.length < payloadOffset)
      throw new Error("invalid publish");
    const topic = body.subarray(2, topicLength + 2).toString("utf8");
    if (qos === 1)
      this.#socket?.write(
        packet(0x40, body.subarray(topicLength + 2, payloadOffset)),
      );
    const payload = body.subarray(payloadOffset).toString("utf8");
    if (payload.length > 253) return;
    if (this.panelSettingTopic(topic, payload)) return;
    const [root, entity, domain, status, scope, field, extra] =
      topic.split("/");
    if (!root || !entity || status !== "status") return;
    const key = `${root}/${entity}`, lens = domain === "camhead" && scope === "volatile" && field === "lens" && extra === "control" && topic.split("/").length === 7;
    if (extra !== undefined && !lens) return;
    if (domain === "camhead") {
      if (scope === "volatile" && field === "control" && payload === "deleted") {
        const had = [this.#feedback, this.#cameras, this.#cameraGroups].map((rows) => rows.delete(key)).some(Boolean);
        if (this.#gone.size < 16_384) this.#gone.add(key);
        if (had) this.changed();
        return;
      }
      // What else it left behind comes before or after that, in no fixed order.
      if (this.#gone.has(key)) { if (scope === "volatile" && field === "control" && payload !== "") this.#gone.delete(key); else return; }
    }
    if (domain === "camhead" && scope === "volatile" && field === "groups") {
      // Only the group list for Select group's choices, so it wakes nothing.
      const names = [...new Set(payload.split(",").map((name) => name.trim()).filter((name) => name !== "" && name.length <= 15))];
      if (!names.length) this.#cameraGroups.delete(key);
      else if (this.#cameraGroups.has(key) || this.#cameraGroups.size < MAX_ENTITIES) this.#cameraGroups.set(key, names.slice(0, 32));
      return;
    }
    if (domain === "camhead") {
      if (!this.#feedback.has(key) && this.#feedback.size >= MAX_ENTITIES)
        return;
      const prior = this.#feedback.get(key) ?? {
        address: key,
        number: null,
        name: "",
        online: null,
        lensOnline: null,
        recording: null,
        recordingLocked: false,
        recordingSequence: 0,
        variableNd: false,
        ndClear: null,
        procPriority: null,
        wbTemp: null,
        wbTint: null,
        baseGain: null,
        model: "",
        recordMode: null,
        persistentLock: false,
        volatileLock: false,
      };
      let next = prior;
      if (lens) next = { ...prior, lensOnline: payload === "online" ? true : payload === "offline" ? false : null };
      else if (scope === "persist" && field === "number")
        next = {
          ...prior,
          number: /^[1-9]\d{0,5}$/u.test(payload) ? Number(payload) : null,
        };
      else if (scope === "persist" && field === "name")
        next = { ...prior, name: payload };
      else if (scope === "persist" && field === "model")
        next = { ...prior, model: payload };
      else if (
        (scope === "persist" || scope === "volatile") &&
        field === "rec_lock"
      ) {
        const locked = payload !== "0";
        next =
          scope === "persist"
            ? {
                ...prior,
                persistentLock: locked,
                recordingLocked: locked || prior.volatileLock,
              }
            : {
                ...prior,
                volatileLock: locked,
                recordingLocked: locked || prior.persistentLock,
              };
      } else if (scope === "volatile" && field === "capabilities")
        next = {
          ...prior,
          recordMode: parseRecordMode(payload),
          variableNd: cameraCapability(payload, 7, 0x20) ?? prior.variableNd,
        };
      else if (
        (scope === "persist" || scope === "volatile") &&
        field === "nd_filter_clear"
      ) {
        // A camera's own broker keeps it under persist, an RCP or Gateway under volatile. "0" is ND in, "1" is clear.
        const ndClear = payload === "1" ? true : payload === "0" ? false : null;
        next = {
          ...prior,
          ndClear,
          ...(scope === "persist" ? { variableNd: ndClear !== null } : {}),
        };
      }
      // Kept under persist and volatile, as the unit's CamHead.Tally service keeps it (firmware 26.11.1rc4).
      else if ((scope === "persist" || scope === "volatile") && field === "proc_priority") {
        const value = /^\d{1,3}$/u.test(payload.trim()) ? Number(payload.trim()) : null;
        next = { ...prior, procPriority: value !== null && value <= 255 ? value : null };
      }
      // The set temperature, not wb_temp_k, which follows the camera's own reading and lags behind a change.
      else if ((scope === "persist" || scope === "volatile") && (field === "wb_temp" || field === "wb_tint")) {
        const value = payload.trim() === "" ? Number.NaN : Number(payload);
        next = { ...prior, [field === "wb_temp" ? "wbTemp" : "wbTint"]: Number.isFinite(value) ? value : null };
      }
      // A camera's own broker keeps its base gain under persist, an RCP or Gateway under volatile: RCP 1
      // reported camera 1, a Burano, as volatile "Low" and "High" when its panel stepped it (Nov 18 2026).
      else if (
        (scope === "persist" || scope === "volatile") &&
        field === "gain_mode"
      )
        next = { ...prior, baseGain: payload.trim() || null };
      else if (scope === "volatile" && field === "control")
        // An empty report is the RCP clearing the one it kept, as when the camera's RIO goes: nothing reaches it now.
        next = {
          ...prior,
          online: payload === "online" ? true : payload === "" ? null : false,
          ...(payload === "online" ? {} : { recording: null }),
        };
      else if (scope === "volatile" && field === "recording")
        next = {
          ...prior,
          recording: payload === "1" ? true : payload === "0" ? false : null,
          recordingSequence: (header & 1) === 0 ? ++this.#sequence : 0,
        };
      // The broad status subscription also carries lens/parameter traffic CCC
      // does not use. Only observable changes should wake recording and UI
      // consumers. Live recording reports keep their fresh sequence even when
      // the recording value is unchanged, so command confirmation still wakes.
      if (
        next === prior ||
        (Object.keys(next) as (keyof CyanViewCameraObservation)[]).every(
          (field) => next[field] === prior[field],
        )
      )
        return;
      this.#feedback.set(key, next);
      this.changed();
      if (field !== "number") return;
    }
    if (domain === "camhead" && scope === "persist" && field === "number") {
      if (!/^[1-9]\d{0,5}$/u.test(payload)) this.#cameras.delete(key);
      else if (
        /^[1-9]\d{0,5}$/u.test(payload) &&
        (this.#cameras.has(key) || this.#cameras.size < MAX_ENTITIES)
      )
        this.#cameras.set(key, Number(payload));
    } else if (
      (domain === "rcp" && scope === "volatile" && (field === "active_camera" || field === "group")) ||
      (domain === "rcp_helper" && scope === "volatile" && field === "control")
    ) {
      if (!this.#panels.has(key) && this.#panels.size >= 32)
        throw new Error("too many panels");
      const panel = this.#panels.get(key) ?? {
        activeCamera: null,
        online: null,
        group: null,
      };
      if (domain === "rcp" && field === "group") {
        panel.group = payload.slice(0, 15);
        this.#groupReports += 1;
      } else if (domain === "rcp") {
        panel.activeCamera = payload || null;
        this.#activeCameraReports += 1;
      } else panel.online = payload === "online";
      this.#panels.set(key, panel);
    } else return;
    this.#lastEventAt = new Date().toISOString();
    // Once ready, a camera change shows at once rather than after discovery's settling pause.
    if (domain === "rcp" && this.#phase === "ready") this.changed();
    this.updateState();
  }

  /** Keeps a panel setting or firmware version the panel published. True when the topic was one. */
  private panelSettingTopic(topic: string, payload: string): boolean {
    const segments = topic.split("/");
    if (segments.length === 6 && segments[2] === "system" && segments[3] === "status" && segments[4] === "volatile" && (segments[5] === "Uptime" || segments[5] === "AppRestarts")) {
      const root = segments[0]!;
      if (root !== segments[1] || (!this.#uptimes.has(root) && this.#uptimes.size >= 32)) return true;
      const prior = this.#uptimes.get(root), up = segments[5] === "Uptime" ? uptimeMs(payload) : null;
      // It is said again and again, and only when it started matters. A minute or so either way is the same start.
      const started = up === null ? null : Date.now() - up, next = { startedAt: started === null ? prior?.startedAt ?? 0 : prior?.startedAt && Math.abs(started - prior.startedAt) < 90_000 ? prior.startedAt : started, restarts: segments[5] === "AppRestarts" && /^\d{1,6}$/u.test(payload) ? Number(payload) : prior?.restarts ?? null };
      if (prior?.startedAt === next.startedAt && prior.restarts === next.restarts) return true;
      this.#uptimes.set(root, next);
      this.changed();
      return true;
    }
    if (segments.length === 6 && segments[2] === "system" && segments.slice(3).join("/") === "status/volatile/OSVersion") {
      if (segments[0] !== segments[1] || (!this.#systems.has(segments[0]!) && this.#systems.size >= 32)) return true;
      if (payload === "") this.#systems.delete(segments[0]!); else this.#systems.set(segments[0]!, payload.slice(0, 64));
      this.#lastEventAt = new Date().toISOString();
      this.changed();
      return true;
    }
    if (segments.length < 6 || (segments[2] !== "rcp" && segments[2] !== "ij") || segments[3] !== "status") return false;
    const rest = segments.slice(2).join("/");
    const version = rest === "rcp/status/volatile/version/soft" ? "version" : rest === "ij/status/volatile/version/soft" ? "joystickVersion" : null;
    const persist = /^(rcp|ij)\/status\/persist\/([a-z0-9_]+)$/u.exec(rest);
    // The panel's own mirror of the active camera and the joystick's error counters aren't settings.
    const key = persist && !(persist[1] === "rcp" && persist[2] === "post") ? persist[1] + "/" + persist[2] : null;
    if (version === null && key === null) return segments[4] === "persist" || rest.endsWith("/version/soft");
    const owner = `${segments[0]}/${segments[1]}`;
    if (!this.#settings.has(owner) && this.#settings.size >= 32) return true;
    const entry = this.#settings.get(owner) ?? { values: new Map<string, string>(), version: null, joystickVersion: null };
    if (version !== null) entry[version] = payload || null;
    else if (payload === "") entry.values.delete(key!);
    else if (entry.values.has(key!) || entry.values.size < 64) entry.values.set(key!, payload);
    this.#settings.set(owner, entry);
    this.#lastEventAt = new Date().toISOString();
    this.changed();
    return true;
  }

  /** What this controller says of itself: its CyanOS, when it started, and how often its software restarted since. */
  system(): { osVersion: string | null; startedAt: number | null; restarts: number | null } | null {
    const serial = this.definition.serial?.toLowerCase(), roots = [...new Set([...this.#systems.keys(), ...this.#uptimes.keys()])];
    const root = roots.find((name) => name.toLowerCase() === serial);
    if (root === undefined) return null;
    const up = this.#uptimes.get(root);
    return { osVersion: this.#systems.get(root) ?? null, startedAt: up?.startedAt || null, restarts: up?.restarts ?? null };
  }

  /** How many connections the broker has accepted; it grows each time the RCP is reached again, as after a restart. */
  get connections(): number { return this.#connections; }

  /** This controller's panel settings: the one panel under its own serial (or its camera root). Null while none, or more than one, has reported. */
  panelSettings(): PanelSettingsSnapshot | null {
    const owners = [...this.#settings.keys()];
    const serial = this.definition.serial?.toLowerCase();
    const root = owners.map((owner) => owner.split("/")[0]!).find((candidate) => candidate.toLowerCase() === serial) ?? this.cameraRoot();
    const mine = root === null ? owners : owners.filter((owner) => owner.startsWith(root + "/"));
    if (mine.length !== 1) return null;
    const entry = this.#settings.get(mine[0]!)!;
    return Object.freeze({ panel: mine[0]!, values: Object.freeze(Object.fromEntries(entry.values)), version: entry.version, joystickVersion: entry.joystickVersion, osVersion: this.#systems.get(mine[0]!.split("/")[0]!) ?? null, activeCamera: this.#panels.get(mine[0]!)?.activeCamera ?? null });
  }

  /** Sets one panel setting: `rcp/<key>` or `ij/<key>` to the payload. Resolves when the broker has it; the panel confirms by publishing the setting again. */
  async setPanelSetting(key: string, payload: string, signal?: AbortSignal): Promise<void> {
    if (!/^(rcp|ij)\/[a-z0-9_]+$/u.test(key) || payload.length > 253 || /[\u0000-\u001f]/u.test(payload)) throw unavailable("Not a panel setting");
    const settings = this.panelSettings();
    if (settings === null) throw unavailable("This RCP hasn’t reported its panel settings");
    if (!this.#connected || !this.#subscribed || this.#socket === undefined) throw unavailable(this.#lastError ?? undefined);
    await this.publishCommand(`${settings.panel}/${key.replace(/^(rcp|ij)\//u, "$1/action/set/")}`, payload, signal);
  }

  private selectedPanel(): [string, Panel] | null {
    const root = this.cameraRoot();
    const panels = [...this.#panels].filter(([key]) => key.startsWith(root + '/'));
    return panels.length === 1 ? panels[0]! : null;
  }

  private updateState(): void {
    if (!this.#subscribed) return;
    // Settle retained discovery before allowing the first command; later ambiguity also disables selection.
    if (this.#discovery !== undefined) return;
    this.#discovery = setTimeout(() => {
      this.#discovery = undefined;
      const roots = [...new Set([...this.#cameras.keys()].map(key => key.split('/')[0]!))];
      this.#lastError =
        this.cameraRoot() !== null ? null
          : roots.length === 1 && this.otherController(roots[0]!) ? 'This address answered as another controller (' + roots[0]!.toUpperCase() + '). Press Refresh all to reconnect.'
          : 'No unique Cyanview camera root was found on this broker';
      this.#phase = this.#lastError === null ? "ready" : "unavailable";
      this.changed();
    }, 100);
    this.#discovery.unref();
    if (this.cameraRoot() === null) {
      this.#phase = "checking";
      this.#lastError = null;
      this.changed();
    }
  }
}
