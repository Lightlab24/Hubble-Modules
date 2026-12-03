import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  decodeModuleChoice,
  moduleFeedbackKey,
  type ModuleContext,
  type ModuleFeedbackSubscription,
  type ModuleFeedbackAppearance,
  type ModulePeer,
  type ModuleValues,
} from "@hubble/module-sdk";
import { matrix } from "./matrix.js";
import type { TslReceiver } from "./receiver.js";

/** This module's own routing on tally (merged in from TALLY Switch), which Follow buttons drive. */
export interface FollowTarget {
  isFollowing(): boolean;
  follow(mode: "follow" | "unfollow" | "toggle"): Promise<boolean>;
}

const Settings = z.object({
  indicationEnabled: z.boolean().default(true),
  programFlag: z.int().min(1).max(4).default(2),
  previewFlag: z.int().min(1).max(4).default(1),
  redFields: z
    .array(z.enum(["left", "text", "right"]))
    .min(1)
    .default(["text"]),
  cycleMs: z.int().min(500).max(10000).default(2000),
  glow: z.boolean().default(true),
});
const Input = z.object({
  actionColumnId: z.string().uuid(),
  actionId: z.string(),
  values: z.record(z.string(), z.json()),
  settings: Settings,
});
const Stored = z.object({
  following: z.boolean().default(true),
  columns: z.record(z.string().uuid(), z.boolean()).default({}),
});
type Input = z.infer<typeof Input>;
const editor = matrix.fields.find(
  (field) => field.id === "actionType",
)!.choiceEditor!;
const brighten = (color: string) =>
  `#${[1, 3, 5]
    .map((start) => {
      const value = parseInt(color.slice(start, start + 2), 16);
      return Math.round(value + (255 - value) * 0.35)
        .toString(16)
        .padStart(2, "0");
    })
    .join("")
    .toUpperCase()}`;

/** Protocol decisions and follow persistence belong to this independently updated worker. */
export class MatrixFeedback {
  private subscriptions: {
    request: ModuleFeedbackSubscription;
    input: Input;
  }[] = [];
  private signatures = new Map<string, string>();
  private state = Stored.parse({});
  private writes = Promise.resolve();
  private closed = false;
  private peer: ModulePeer | undefined;
  private peerState: boolean | null = null;
  private peerRefreshPending = false;
  private peerTimer: ReturnType<typeof setInterval> | undefined;
  private peerUnsubscribe: (() => Promise<void>) | undefined;
  private async refreshPeer(): Promise<void> {
    const exchange = this.context.modules;
    if (!exchange || this.closed || this.peerRefreshPending) return;
    this.peerRefreshPending = true;
    try {
      const bindings = (await exchange.bindings()).filter(
        (binding) =>
          binding.target.moduleId === "hubble-tally-switch" &&
          binding.allowActions &&
          !binding.unresolved,
      );
      const target = this.context.settings.routingPeer
        ? bindings.find(
            (binding) =>
              binding.target.kind === "connection" &&
              binding.target.connectionId === this.context.settings.routingPeer,
          )?.target
        : bindings.length === 1
          ? bindings[0]!.target
          : undefined;
      if (
        JSON.stringify(target) !== JSON.stringify(this.peer) ||
        (target && !this.peerUnsubscribe)
      ) {
        await this.peerUnsubscribe?.();
        this.peerUnsubscribe = undefined;
        this.peer = target;
        this.peerState = null;
        if (target)
          this.peerUnsubscribe = await exchange.subscribe(
            { kind: "data", target, id: "following", version: 1 },
            (event) => {
              if (this.closed) return;
              if (event.kind === "availability" && !event.available)
                this.peerState = null;
              if (event.kind === "data")
                this.peerState = z
                  .object({ following: z.boolean() })
                  .parse(event.value).following;
              this.emit();
            },
          );
      }
      this.peerState = target
        ? z.object({ following: z.boolean() }).parse(
            await exchange.query(target, {
              id: "following",
              version: 1,
              input: null,
            }),
          ).following
        : null;
    } catch {
      this.peerState = null;
    } finally {
      this.peerRefreshPending = false;
      this.emit();
    }
  }
  private readonly file: string | undefined;
  constructor(
    private readonly context: ModuleContext,
    private readonly receiver: () => TslReceiver,
    /** With routing here, TALLY Switch follow buttons follow it rather than another module. */
    private readonly routing?: FollowTarget,
  ) {
    this.file = context.runtimeDirectory
      ? path.join(context.runtimeDirectory, "matrix-following.json")
      : undefined;
  }
  async start(): Promise<void> {
    if (!this.routing) {
      this.peerTimer = setInterval(() => void this.refreshPeer(), 1000);
      this.peerTimer.unref();
      void this.refreshPeer();
    }
    if (!this.file) return;
    try {
      const text = await readFile(this.file, "utf8");
      if (text.length > 65536)
        throw new Error("Invalid saved Tally follow state");
      this.state = Stored.parse(JSON.parse(text));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      try {
        const legacy = await readFile(
          path.join(path.dirname(this.file), "legacy-runtime.json"),
          "utf8",
        );
        if (legacy.length > 65536)
          throw new Error("Invalid legacy Tally state");
        this.state = Stored.parse(JSON.parse(legacy));
        await mkdir(path.dirname(this.file), { recursive: true });
        await writeFile(this.file, JSON.stringify(this.state), {
          flag: "wx",
          mode: 0o600,
        });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
  }
  subscribe(requests: readonly ModuleFeedbackSubscription[]): void {
    this.subscriptions = requests
      .filter((request) => request.id === "matrix")
      .map((request) => ({ request, input: Input.parse(request.fields) }));
    this.signatures.clear();
    this.emit();
  }
  columns(): string[] {
    return [
      ...new Set(this.subscriptions.map((item) => item.input.actionColumnId)),
    ];
  }
  private enabled(input: Input): boolean {
    return (
      this.state.following &&
      (this.state.columns[input.actionColumnId] ??
        input.settings.indicationEnabled)
    );
  }
  emit(): void {
    if (this.closed || this.subscriptions.length === 0) return;
    const health = this.receiver().health();
    for (const { request, input } of this.subscriptions) {
      const choice = decodeModuleChoice(
        editor,
        String(input.values.actionType ?? ""),
      );
      let active: boolean | null = null;
      // Green tally, read beside Red tally (active) on a Tally Feedback row.
      let preview: boolean | null = null;
      const appearance: ModuleFeedbackAppearance = {
        backgroundColor: null,
        glow: null,
        cells: {},
      };
      if (choice && input.values.enabled !== false) {
        const observer = choice.value === "tally-feedback";
        if (observer) {
          const address = z
            .int()
            .min(0)
            .max(65534)
            .safeParse(input.values.tallyAddress);
          const screen = z
            .int()
            .min(0)
            .max(65534)
            .safeParse(input.values.tallyScreen);
          const display =
            address.success && screen.success
              ? this.receiver().resolve(screen.data, address.data)
              : undefined;
          if (health.phase === "listening" && display?.fresh) {
            const shown = this.enabled(input);
            if (display.protocol === "3.1") {
              active = shown && display.flags[input.settings.programFlag - 1] === true;
              preview = shown && display.flags[input.settings.previewFlag - 1] === true;
            } else {
              // A 5.0 lamp is 1 red, 2 green or 3 amber, which is both.
              const lamps = input.settings.redFields.map((field) => display[field]);
              active = shown && lamps.some((lamp) => lamp === 1 || lamp === 3);
              preview = shown && lamps.some((lamp) => lamp === 2 || lamp === 3);
            }
          }
          appearance.cells = {
            tallyAddress: {
              color: active === true ? RED : preview === true ? GREEN : null,
              label:
                `${String(input.values.tallyAddress ?? "")}${display?.label ? ` · ${display.label}` : ""}`.slice(
                  0,
                  160,
                ),
            },
          };
        } else if (
          choice.value.startsWith("button-tally") ||
          choice.value === "follow-tally"
        )
          active = this.enabled(input);
        else if (choice.value.startsWith("tally-switch"))
          active = this.routing ? this.routing.isFollowing() : this.peerState;
        const override = Number(input.values.glowCycleMs ?? 0);
        const cycleMs = override === 0 ? input.settings.cycleMs : override;
        const glows = cycleMs >= 500 && cycleMs <= 10000;
        const legacy = legacyLook(choice);
        if (legacy) {
          // Saved with its feedback, colours and glow in the Action cell: lit as it was.
          if (active !== null && legacy.enabled) {
            appearance.backgroundColor = active ? legacy.onAir : legacy.offAir;
            if (active && legacy.glow && glows)
              appearance.glow = { color: brighten(legacy.onAir), cycleMs };
            if (observer && appearance.cells?.tallyAddress)
              appearance.cells.tallyAddress.color = active ? legacy.onAir : null;
          } else if (observer && appearance.cells?.tallyAddress)
            appearance.cells.tallyAddress.color = null;
        } else if (active !== null) {
          // Red tally, Green tally or Following: Hubble lights each as the key's Feedback column
          // sets it, and lights nothing for one that is turned off there.
          appearance.triggers = observer
            ? [...(active ? ["red"] : []), ...(preview ? ["green"] : [])]
            : active
              ? ["following"]
              : [];
          if (observer && active && input.settings.glow && glows)
            appearance.glow = { color: brighten(RED), cycleMs };
          // A control saved as its "-glow" choice keeps glowing while it follows.
          if (!observer && active && choice.parameters.glow === true && glows)
            appearance.glow = { color: brighten(RED), cycleMs };
        }
      }
      const state =
        active === null ? "unavailable" : active ? "active" : "inactive";
      const signature = JSON.stringify([state, appearance]),
        key = moduleFeedbackKey(request.id, request.fields);
      if (this.signatures.get(key) === signature) continue;
      this.signatures.set(key, signature);
      this.context.publishFeedback({
        ...request,
        state,
        appearance,
        observedAt: new Date().toISOString(),
      });
    }
  }
  async executeLegacy(action: {
    type: string;
    actionId: string;
    actionColumnId: string;
    followMode?: string;
    targetColumnId?: string;
    indication?: boolean;
  }): Promise<void> {
    const input = this.subscriptions.find(
      (item) => item.input.actionColumnId === action.actionColumnId,
    )?.input;
    await this.execute({
      actionColumnId: action.actionColumnId,
      actionId: action.actionId,
      settings: input?.settings ?? Settings.parse({}),
      values: {
        actionType:
          action.type === "tsl.follow"
            ? "follow-tally"
            : action.type === "tsl.tally-switch"
              ? "tally-switch"
              : "set-indication",
        followMode: action.followMode ?? "follow",
        targetColumnId: action.targetColumnId ?? action.actionColumnId,
        indication: action.indication ?? true,
      },
    });
  }
  async execute(fields: ModuleValues, signal?: AbortSignal): Promise<void> {
    const input = Input.parse(fields),
      choice = decodeModuleChoice(
        editor,
        String(input.values.actionType ?? ""),
      );
    if (!choice) throw new Error("Choose a valid Tally action");
    if (choice.value === "tally-feedback" || choice.value === "") return;
    const mode =
      choice.value === "follow-tally" || choice.value === "tally-switch"
        ? String(input.values.followMode)
        : choice.value.split("-").at(-1);
    if (choice.value.startsWith("tally-switch") && this.routing) {
      await this.routing.follow(z.enum(["follow", "unfollow", "toggle"]).parse(mode));
      this.emit();
      return;
    }
    if (choice.value.startsWith("tally-switch")) {
      const exchange = this.context.modules;
      await this.refreshPeer();
      if (!exchange || !this.peer) throw new Error("Add a TALLY Switch module");
      const result = await exchange.execute(
        this.peer,
        "follow",
        { mode: z.enum(["follow", "unfollow", "toggle"]).parse(mode) },
        signal,
      );
      if (result.status !== "success") throw new Error(result.message);
      await this.refreshPeer();
      return;
    }
    const target =
      choice.value === "set-indication"
        ? z.string().uuid().parse(input.values.targetColumnId)
        : input.actionColumnId;
    if (
      !this.subscriptions.some((item) => item.input.actionColumnId === target)
    ) {
      if (choice.value !== "set-indication" || !this.context.modules)
        throw new Error("Target Tally column is unavailable");
      const exchange = this.context.modules;
      for (const binding of await exchange.bindings()) {
        if (
          !binding.allowActions ||
          binding.unresolved ||
          binding.target.moduleId !== "hubble-tsl"
        )
          continue;
        const columns = z.array(z.string().uuid()).parse(
          await exchange.query(binding.target, {
            id: "matrix-columns",
            version: 1,
            input: null,
          }),
        );
        if (!columns.includes(target)) continue;
        const result = await exchange.execute(
          binding.target,
          "set-column-indication",
          {
            columnId: target,
            enabled: z.boolean().parse(input.values.indication),
          },
          signal,
        );
        if (result.status !== "success") throw new Error(result.message);
        return;
      }
      throw new Error(
        "Target Tally column is unavailable; check that its receiver is on",
      );
    }
    const saving = this.writes.then(async () => {
      signal?.throwIfAborted();
      if (this.closed) throw new Error("Tally module stopped");
      const next = structuredClone(this.state);
      if (!next.following) {
        for (const { input } of this.subscriptions)
          next.columns[input.actionColumnId] = false;
        next.following = true;
      }
      next.columns[target] =
        choice.value === "set-indication"
          ? z.boolean().parse(input.values.indication)
          : mode === "toggle"
            ? !this.enabled(input)
            : mode === "follow";
      if (this.file) {
        await mkdir(path.dirname(this.file), { recursive: true });
        await writeFile(`${this.file}.tmp`, JSON.stringify(next), {
          mode: 0o600,
        });
        await rename(`${this.file}.tmp`, this.file);
      }
      if (this.closed) return;
      this.state = next;
      this.emit();
    });
    this.writes = saving.catch(() => {});
    await saving;
  }
  async close(): Promise<void> {
    this.closed = true;
    clearInterval(this.peerTimer);
    await this.peerUnsubscribe?.();
    await this.writes;
    this.subscriptions = [];
    this.signatures.clear();
  }
}

const RED = "#B91C1C";
const GREEN = "#16A34A";
/**
 * A row saved with its feedback, colours and glow in its Action cell
 * (`tally-feedback;feedback=on;colors=#on|#off;glow=on`), before they were set in the key's
 * Feedback column (1.7.0). Such a row keeps its look; every other row is lit by Red tally, Green
 * tally or Following.
 */
export function legacyLook(choice: {
  readonly parameters: Record<string, unknown>;
  readonly explicit: boolean;
}): { enabled: boolean; onAir: string; offAir: string; glow: boolean } | null {
  const saved = choice.parameters;
  if (!choice.explicit || !("colors" in saved || "feedback" in saved || "glow" in saved))
    return null;
  const colors = Array.isArray(saved.colors)
    ? (saved.colors as string[])
    : typeof saved.colors === "string"
      ? saved.colors.split("|")
      : [RED, "#000000"];
  return {
    enabled: saved.feedback !== false && saved.feedback !== "off",
    onAir: colors[0] ?? RED,
    offAir: colors[1] ?? "#000000",
    glow: saved.glow === true || saved.glow === "on",
  };
}
